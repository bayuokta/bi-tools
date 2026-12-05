interface PlaceholderViewProps {
  title: string;
}

export function PlaceholderView({ title }: PlaceholderViewProps) {
  return (
    <section className="view">
      <header className="view-header">
        <div>
          <h2>{title}</h2>
          <p>This view is not migrated yet.</p>
        </div>
        <span className="app-badge">React preview</span>
      </header>
      <div className="empty-state">
        <p>
          The legacy interface is still available at <code>/</code>. This page
          will be ported in a later migration phase.
        </p>
      </div>
    </section>
  );
}
