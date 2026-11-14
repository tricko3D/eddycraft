ObjC.import('AppKit');
ObjC.import('PDFKit');

const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
const document = $.PDFDocument.alloc.initWithData(data);
if (!document.pageCount) throw Error('Could not open the placement PDF.');

$.NSApplication.sharedApplication.setActivationPolicy(0);
$.NSApplication.sharedApplication.activateIgnoringOtherApps(true);
const info = $.NSPrintInfo.sharedPrintInfo.copy;
info.setScalingFactor(1);
info.setLeftMargin(0);
info.setRightMargin(0);
info.setTopMargin(0);
info.setBottomMargin(0);
const mediaBox = document.pageAtIndex(0).boundsForBox(0);
info.setPaperSize(mediaBox.size);
// PDFPrintPageScaleNone preserves the document's physical dimensions.
const operation = document.printOperationForPrintInfoScalingModeAutoRotate(info, 0, false);
operation.setShowsPrintPanel(true);
operation.setShowsProgressPanel(true);
operation.runOperation;
