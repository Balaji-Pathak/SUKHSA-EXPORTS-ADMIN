/**
 * How many pages were opened inside the app since this browser tab last loaded the site (not counting reloads).
 * AppFrame counts every page change. A "Back"-style button only goes back when the page before was one of ours:
 * going back past a full page load would leave the app's document (the browser then reloads it, and with unsaved
 * changes it shows its own "Leave site?" prompt).
 */
let pages = 0;

export const countPage = () => {
  pages++;
};

/** True when the page before this one was opened inside the app (so router.back() stays in the app). */
export const cameFromApp = () => pages > 1;
