/** A tool is discarded without a warning if it made no document edits.
 * A user-confirmed preference can suppress subsequent dirty-edit warnings. */
export function requiresDiscardConfirmation(
  sessionDocument:unknown,currentDocument:unknown,dontAskAgain:boolean,
):boolean {
  return !dontAskAgain&&JSON.stringify(sessionDocument)!==JSON.stringify(currentDocument);
}
