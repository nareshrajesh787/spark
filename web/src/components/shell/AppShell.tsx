import { NavGuardProvider } from "./nav-guard";
import { Sidebar, SkipLink } from "./Sidebar";

const CONTENT = "content";

/**
 * Wraps every signed-in page: the sidebar beside it on a wide screen, nothing
 * visible on a narrow one. Each page brings its own `<main>`.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <NavGuardProvider>
      <div className="flex flex-1 flex-col lg:flex-row">
        <SkipLink target={CONTENT} />
        <Sidebar />
        <div
          id={CONTENT}
          tabIndex={-1}
          className="flex min-w-0 flex-1 flex-col outline-none"
        >
          {children}
        </div>
      </div>
    </NavGuardProvider>
  );
}
