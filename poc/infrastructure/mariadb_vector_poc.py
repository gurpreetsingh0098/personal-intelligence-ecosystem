#!/usr/bin/env python3
"""MariaDB 11.8 native vector-search proof of concept.

Uses PyMySQL only as a test client. It creates a temporary-purpose table in the
configured database, inserts deterministic 768-dimensional fixtures, checks
that EXPLAIN selects the VECTOR index, verifies nearest-neighbour ordering, and
drops the table unless --keep-table is supplied.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import statistics
import sys
import time
from pathlib import Path
from typing import Any

import pymysql
from pymysql.cursors import DictCursor

DIMENSIONS = 768
TABLE_NAME = "pie_poc_vector_embeddings"
REPOSITORY_ROOT = Path(__file__).resolve().parents[2]


def read_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        values[key.strip()] = value
    return values


def get_config() -> dict[str, Any]:
    file_values = read_env_file(REPOSITORY_ROOT / "infra" / ".env")

    def setting(key: str, fallback: str) -> str:
        return os.environ.get(key, file_values.get(key, fallback))

    return {
        "host": setting("MARIADB_HOST", "127.0.0.1"),
        "port": int(setting("MARIADB_PORT", "3307")),
        "user": setting("MARIADB_USER", "app"),
        "password": setting("MARIADB_PASSWORD", ""),
        "database": setting("MARIADB_DATABASE", "personal_intelligence"),
    }


def normalized_vector(rng: random.Random) -> list[float]:
    values = [rng.uniform(-1.0, 1.0) for _ in range(DIMENSIONS)]
    magnitude = math.sqrt(sum(value * value for value in values))
    return [value / magnitude for value in values]


def batches(items: list[tuple[int, str, str]], size: int = 32):
    for start in range(0, len(items), size):
        yield items[start : start + size]


def seed_vectors(cursor: DictCursor, rows: int) -> str:
    rng = random.Random(20261129)
    first_vector: str | None = None
    generated: list[tuple[int, str, str]] = []

    insert_sql = (
        f"INSERT INTO {TABLE_NAME} (id, label, embedding) "
        "VALUES (%s, %s, VEC_FromText(%s))"
    )

    for item_id in range(1, rows + 1):
        vector = normalized_vector(rng)
        vector_text = json.dumps(vector, separators=(",", ":"), allow_nan=False)
        if item_id == 1:
            first_vector = vector_text
        generated.append((item_id, f"sample-{item_id}", vector_text))

        if len(generated) == 32:
            cursor.executemany(insert_sql, generated)
            generated.clear()

    if generated:
        cursor.executemany(insert_sql, generated)

    if first_vector is None:
        raise RuntimeError("No vector fixture was generated.")
    return first_vector


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--rows",
        type=int,
        default=4096,
        help="Number of deterministic 768-dimensional vectors to insert (default: 4096).",
    )
    parser.add_argument(
        "--keep-table",
        action="store_true",
        help=f"Keep {TABLE_NAME} after the test for manual EXPLAIN inspection.",
    )
    args = parser.parse_args()

    if not 1024 <= args.rows <= 20000:
        parser.error("--rows must be between 1024 and 20000 for a meaningful index test.")

    config = get_config()
    if not config["password"]:
        print(
            "MARIADB_PASSWORD is missing. Set it in infra/.env or the process environment.",
            file=sys.stderr,
        )
        return 2

    print(
        f"Connecting to MariaDB at {config['host']}:{config['port']} "
        f"(database={config['database']})"
    )
    connection = pymysql.connect(
        host=config["host"],
        port=config["port"],
        user=config["user"],
        password=config["password"],
        database=config["database"],
        charset="utf8mb4",
        autocommit=False,
        connect_timeout=10,
        cursorclass=DictCursor,
    )

    succeeded = False
    try:
        with connection.cursor() as cursor:
            cursor.execute(f"DROP TABLE IF EXISTS {TABLE_NAME}")
            cursor.execute(
                f"""
                CREATE TABLE {TABLE_NAME} (
                    id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
                    label VARCHAR(64) NOT NULL,
                    embedding VECTOR({DIMENSIONS}) NOT NULL
                ) ENGINE=InnoDB
                """
            )

            started = time.perf_counter()
            query_vector = seed_vectors(cursor, args.rows)
            connection.commit()
            seed_seconds = time.perf_counter() - started
            print(f"Inserted {args.rows:,} vectors of {DIMENSIONS} dimensions in {seed_seconds:.2f}s.")

            started = time.perf_counter()
            cursor.execute(
                f"""
                ALTER TABLE {TABLE_NAME}
                ADD VECTOR INDEX (embedding) M=16 DISTANCE=cosine
                """
            )
            connection.commit()
            index_seconds = time.perf_counter() - started
            print(f"Built cosine VECTOR index in {index_seconds:.2f}s.")

            explain_sql = f"""
                EXPLAIN
                SELECT id
                FROM {TABLE_NAME}
                ORDER BY VEC_DISTANCE_COSINE(embedding, VEC_FromText(%s)) ASC
                LIMIT 10
            """
            cursor.execute(explain_sql, (query_vector,))
            plan = cursor.fetchone() or {}
            print("EXPLAIN plan:")
            print(json.dumps(plan, indent=2, default=str))

            selected_key = plan.get("key")
            if selected_key != "embedding":
                raise RuntimeError(
                    "MariaDB did not select the expected VECTOR index. "
                    f"EXPLAIN key was {selected_key!r}; inspect the plan above."
                )

            search_sql = f"""
                SELECT id, VEC_DISTANCE_COSINE(embedding, VEC_FromText(%s)) AS distance
                FROM {TABLE_NAME}
                ORDER BY VEC_DISTANCE_COSINE(embedding, VEC_FromText(%s)) ASC
                LIMIT 10
            """
            timings_ms: list[float] = []
            results: list[dict[str, Any]] = []
            for _ in range(5):
                started = time.perf_counter()
                cursor.execute(search_sql, (query_vector, query_vector))
                results = cursor.fetchall()
                timings_ms.append((time.perf_counter() - started) * 1000)

            if not results:
                raise RuntimeError("Vector search returned no rows.")
            if int(results[0]["id"]) != 1:
                raise RuntimeError(
                    "Nearest-neighbour check failed: expected fixture id 1 first, "
                    f"received id {results[0]['id']}."
                )

            print("Top 10 nearest neighbours:")
            for result in results:
                print(f"  id={result['id']} distance={float(result['distance']):.8f}")
            print(f"Median top-10 query time: {statistics.median(timings_ms):.2f} ms")
            print("PASS: MariaDB selected the VECTOR index and returned the known nearest neighbour.")
            succeeded = True
    finally:
        if not args.keep_table:
            try:
                with connection.cursor() as cursor:
                    cursor.execute(f"DROP TABLE IF EXISTS {TABLE_NAME}")
                connection.commit()
                print(f"Cleaned up {TABLE_NAME}.")
            except Exception as cleanup_error:  # noqa: BLE001 - report cleanup failure, preserve primary error
                print(f"WARNING: could not clean up {TABLE_NAME}: {cleanup_error}", file=sys.stderr)
        connection.close()

    return 0 if succeeded else 1


if __name__ == "__main__":
    raise SystemExit(main())
