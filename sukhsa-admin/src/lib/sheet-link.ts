/**
 * Every "Open sheet" button goes through the panel first: it makes sure the signed-in Admin / CEO
 * can edit that sheet, then forwards to Google. So "You need access" can't happen for a panel admin.
 */
export const openSheetHref = (url: string) => `/api/v1/sheets/open?url=${encodeURIComponent(url)}`;
