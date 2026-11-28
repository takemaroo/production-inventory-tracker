import { useDefaultPageTitle } from './pageTitle';

/** The props of {@link PlaceholderScreen}. */
export interface PlaceholderScreenProps {
  /** The task that builds the real screen, for example "T-043". */
  readonly task: string;
}

/**
 * Architecture 12 and 17: what a screen shows until its own task builds it. T-042 writes the whole route table at
 * once, each address pointing at a component in its area's folder (src/screens/<area>/); each of those draws this.
 * A screen task then replaces its file's content and keeps the file and export names, so it never edits the route
 * table, a shared file.
 *
 * It shows the screen's title from the route table as the page heading (design 12.2: one h1 per screen) and one line
 * naming the task. It sends no request.
 */
export function PlaceholderScreen({ task }: PlaceholderScreenProps) {
  const title = useDefaultPageTitle();
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{title}</h1>
        </div>
      </div>
      <p className="note">This screen is built in {task}.</p>
    </>
  );
}
