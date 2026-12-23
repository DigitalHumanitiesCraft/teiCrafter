// What a program around the editor that gives it its folder (slot folder.open)
// needs to keep a draft: the way to open a document, and the unfinished work
// that stands neither in the document nor in its companions, which are a
// changed data file, as a register, and a comment still being written.

/**
 * @typedef {import("./commentfield.js").Pending} Pending
 * @typedef {{
 *   open: (path: string) => Promise<boolean>, edited: () => boolean, ofFolder: () => boolean,
 *   data: () => Record<string, string>, setData: (name: string, text: string) => void,
 *   readAttached: () => Promise<void>,
 *   comment: () => Pending | null, resumeComment: (pending: Pending) => Promise<boolean>,
 * }} Offered
 *   `open` asks about unsaved work first and says whether the document is open.
 *   `edited` says whether the document or a companion differs from its file.
 *   `ofFolder` says whether the open document is the file of the folder it was
 *   opened from, which it no longer is once it was saved as a new file.
 *   `data` gives the texts of the data files that hold changes, by name.
 *   `readAttached` opens the file of the slot attached, which else waits for its sheet.
 *   `comment` gives the comment being written, null where nothing was typed,
 *   and `resumeComment` puts it back into its form over the same text, false
 *   where its entry is gone or another document was opened
 * @typedef {{
 *   kept: () => boolean | Promise<boolean>, onOpen: (path: string) => Promise<(open: boolean, files?: File[]) => void>,
 *   onChange: () => void, onData: (name: string, text: string, file?: File) => void, onTogether: (handles: any[]) => void | Promise<void>,
 * }} Given
 *   What the program sets. `kept` says whether it keeps the unsaved work of the
 *   open document, so another one opens without the question about it. `onOpen`
 *   is told each document of the folder about to open, whoever asked for it,
 *   may refuse it by throwing the reason, and returns what is called once it is
 *   open or not, with the files as they were read for it. It is asked again where
 *   the person went on working meanwhile. `onChange` is called when the work may
 *   have changed or was saved, and `onData` with a data file that was opened, the
 *   text of its file and the file as read. `onTogether` is told the handles of
 *   the files a change of a register is about to write and may refuse by throwing
 * @typedef {Offered & Given} FolderWork
 */

/** @param {Offered} offered @returns {FolderWork} */
export const createFolderWork = (offered) => ({ ...offered, kept: () => false, onOpen: async () => () => {}, onChange() {}, onData() {}, onTogether() {} });
