import { s } from "../styles/classes";
interface PlaceholderViewProps {
  title: string;
}

export function PlaceholderView({ title }: PlaceholderViewProps) {
  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>{title}</h2>
          <p>This view is not migrated yet.</p>
        </div>
        <span className={s("app-badge")}>React preview</span>
      </header>
      <div className={s("empty-state")}>
        <p>
          The legacy interface is still available at <code>/</code>. This page
          will be ported in a later migration phase.
        </p>
      </div>
    </section>
  );
}
