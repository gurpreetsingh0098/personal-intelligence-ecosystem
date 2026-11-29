const workspaces = [
  { name: "Design Studio", description: "Interfaces, references and design systems", icon: "◈" },
  { name: "Trading Lab", description: "Strategies, rules and research", icon: "⌁" },
  { name: "Media Desk", description: "Films, series and watchlists", icon: "▣" },
  { name: "Research", description: "Ideas, concepts and source material", icon: "⌘" },
];

export default function App() {
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            N
          </div>
          <div>
            <div className="brand-name">Intelligence</div>
            <div className="brand-caption">LOCAL WORKSPACE</div>
          </div>
        </div>

        <button className="capture-button" type="button" disabled>
          <span aria-hidden="true">＋</span> Capture something
        </button>

        <nav aria-label="Primary navigation">
          <p className="nav-label">WORKSPACE</p>
          <a className="nav-item active" href="#inbox">
            <span>↳</span> Inbox <span className="nav-count">0</span>
          </a>
          <a className="nav-item" href="#library">
            <span>▤</span> Library
          </a>
          <a className="nav-item" href="#atlas">
            <span>⌘</span> Atlas
          </a>
          <a className="nav-item" href="#projects">
            <span>▦</span> Projects
          </a>
          <p className="nav-label nav-spaced">INTELLIGENCE</p>
          <a className="nav-item" href="#chat">
            <span>✳</span> AI conversations
          </a>
          <a className="nav-item" href="#agents">
            <span>⟡</span> Agents & skills
          </a>
        </nav>

        <div className="sidebar-footer">
          <span className="status-dot" /> Local services not connected
          <a href="#settings">Settings</a>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="breadcrumbs">
            Workspace <span>/</span> Overview
          </div>
          <div className="topbar-right">
            <span className="local-pill">LOCAL FIRST</span>
            <span className="avatar">G</span>
          </div>
        </header>

        <div className="content-wrap">
          <section className="welcome-block">
            <p className="eyebrow">YOUR PERSONAL INTELLIGENCE</p>
            <h1>
              Good ideas deserve
              <br />
              <em>somewhere to grow.</em>
            </h1>
            <p className="welcome-copy">
              Capture what you discover. Connect what you learn.
              <br className="desktop-break" /> Turn information into something meaningful.
            </p>
            <div className="welcome-actions">
              <button className="primary-button" type="button" disabled>
                ＋ Add your first item
              </button>
              <span className="setup-note">Starter workspace · Capture is not connected yet</span>
            </div>
          </section>

          <section className="overview-grid" aria-label="Workspace overview">
            <article className="metric-card">
              <span>INBOX</span>
              <strong>—</strong>
              <small>Items awaiting attention</small>
            </article>
            <article className="metric-card">
              <span>LIBRARY</span>
              <strong>—</strong>
              <small>Connected knowledge items</small>
            </article>
            <article className="metric-card">
              <span>PROCESSING</span>
              <strong>—</strong>
              <small>Active background jobs</small>
            </article>
          </section>

          <section className="workspace-section">
            <div className="section-heading">
              <div>
                <p className="eyebrow">SPECIALIZED WORKSPACES</p>
                <h2>Explore your ecosystem</h2>
              </div>
              <span className="section-note">Coming online in stages</span>
            </div>
            <div className="workspace-grid">
              {workspaces.map((workspace) => (
                <article className="workspace-card" key={workspace.name}>
                  <div className="workspace-icon" aria-hidden="true">
                    {workspace.icon}
                  </div>
                  <h3>{workspace.name}</h3>
                  <p>{workspace.description}</p>
                  <span className="workspace-status">
                    Planned <span>↗</span>
                  </span>
                </article>
              ))}
            </div>
          </section>
          <footer className="page-footer">
            A thoughtful place for everything you discover.{" "}
            <span>Brand identity to be finalized.</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
