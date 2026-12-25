export function centeredHeaderLogoPlacement(sheet, width = 60, height = 60) {
  const columnWidths = [1, 2].map((column) => Math.floor((sheet.getColumn(column).width || 8.43) * 7 + 5));
  const rowHeights = [1, 2, 3].map((row) => (sheet.getRow(row).height || 15) * 4 / 3);
  const centeredOffset = (sizes, imageSize) => {
    let offset = Math.max(0, (sizes.reduce((total, size) => total + size, 0) - imageSize) / 2);
    for (let index = 0; index < sizes.length; index += 1) {
      if (offset <= sizes[index] || index === sizes.length - 1) return index + offset / sizes[index];
      offset -= sizes[index];
    }
    return 0;
  };

  return {
    tl: {
      col: centeredOffset(columnWidths, width),
      row: centeredOffset(rowHeights, height)
    },
    ext: { width, height },
    editAs: "oneCell"
  };
}
