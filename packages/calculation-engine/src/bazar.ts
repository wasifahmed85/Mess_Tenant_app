export const BAZAR_EDIT_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Milliseconds left in the member edit window, measured from the original creation time. */
export const bazarEditTimeLeft = (createdAt: Date, now: Date) =>
  createdAt.getTime() + BAZAR_EDIT_WINDOW_MS - now.getTime();

/** Exactly 48 hours is still editable; one millisecond later it is locked. */
export const isWithinBazarEditWindow = (createdAt: Date, now: Date) => bazarEditTimeLeft(createdAt, now) >= 0;
