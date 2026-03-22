export const EDITABLE_BRANCH_MAX_ROW = 1;

export function isEditableInsertRow(row) {
  return Number.isInteger(row) && row >= 0 && row <= EDITABLE_BRANCH_MAX_ROW;
}

export function isEditableVerticalSpan(fromRow, toRow) {
  if (!Number.isInteger(fromRow) || !Number.isInteger(toRow)) return false;
  const minRow = Math.min(fromRow, toRow);
  const maxRow = Math.max(fromRow, toRow);
  return minRow >= 0 && maxRow <= EDITABLE_BRANCH_MAX_ROW;
}
