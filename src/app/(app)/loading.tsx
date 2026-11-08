// Shown while a page's data loads: GitHub-style skeleton rows instead of a spinner.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-6">
      <div className="space-y-2 border-b border-line pb-4">
        <div className="skeleton h-7 w-48" />
        <div className="skeleton h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((c) => (
          <div key={c} className="space-y-2 rounded-md border border-line bg-subtle p-2">
            <div className="skeleton m-1 h-4 w-28" />
            {[0, 1].map((r) => (
              <div key={r} className="box space-y-2 p-3">
                <div className="skeleton h-3 w-24" />
                <div className="skeleton h-4 w-full" />
                <div className="skeleton h-4 w-20 rounded-full" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
