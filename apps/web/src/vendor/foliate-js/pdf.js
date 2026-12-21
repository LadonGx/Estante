// Stub added by Estante (not part of upstream foliate-js). `view.js` has `await import('./pdf.js')`
// in its PDF branch, which the reader never takes: PDFs are opened by the PDF reader (spec 09).
export const makePDF = async () => {
    throw new Error('PDF is handled by the PDF reader (spec 09)')
}
