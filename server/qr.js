// A stamp's link as a QR code the page can draw in SVG: { size, path }. qrcode-generator (MIT, no
// dependencies of its own) works out the modules; this file turns each row's dark runs into one path.
import qrcode from 'qrcode-generator'

/** The quiet zone round the code, in modules. Scanners want four. */
export const QUIET = 4

/**
 * The QR code for `text` at error correction level M: { size, path }. `size` is the width in modules,
 * quiet zone included, for the SVG's viewBox. `path` fills the dark modules, one unit each.
 */
export function qrPath(text) {
  const qr = qrcode(0, 'M')
  qr.addData(text, 'Byte')
  qr.make()
  const count = qr.getModuleCount()
  let path = ''
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!qr.isDark(row, col)) continue
      let run = 1
      while (col + run < count && qr.isDark(row, col + run)) run++
      path += `M${col + QUIET} ${row + QUIET}h${run}v1h-${run}z`
      col += run - 1
    }
  }
  return { size: count + QUIET * 2, path }
}
