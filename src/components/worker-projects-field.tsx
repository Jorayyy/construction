type ProjectOption = { id: string; code: string; name: string };

export function WorkerProjectsField({
  projects,
  selectedIds = [],
  help,
}: {
  projects: ProjectOption[];
  selectedIds?: string[];
  help: string;
}) {
  const selected = new Set(selectedIds);

  return (
    <fieldset className="min-w-0">
      <legend className="field-label">
        Projects <span className="font-normal">(optional)</span>
      </legend>
      {projects.length === 0 ? (
        <p className="rounded-[4px] border border-line bg-paper/60 px-3 py-2 text-sm text-ink-soft">
          No active projects yet.
        </p>
      ) : (
        <div className="max-h-48 divide-y divide-line overflow-y-auto rounded-[4px] border border-line bg-surface">
          {projects.map((project) => (
            <label
              key={project.id}
              className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 transition-colors duration-150 hover:bg-paper/60"
            >
              <input
                type="checkbox"
                name="projectIds"
                value={project.id}
                defaultChecked={selected.has(project.id)}
                className="size-4 shrink-0 accent-[var(--ink)]"
              />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">{project.name}</span>
                <span className="block font-mono text-[11px] text-ink-soft">{project.code}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <span className="field-help">{help}</span>
    </fieldset>
  );
}
