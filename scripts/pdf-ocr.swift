// Offline macOS Vision OCR. Build source is retained; input is one owned PNG.
import Foundation
import Vision
import ImageIO
struct Line: Codable {let text:String;let rect:[Double];let confidence:Float}
struct Result: Codable {let engine:String;let lines:[Line]}
do {
 guard CommandLine.arguments.count == 2 else {throw NSError(domain:"DAWN OCR",code:1,userInfo:[NSLocalizedDescriptionKey:"Expected one PNG input"])}
 let url=URL(fileURLWithPath:CommandLine.arguments[1])
 let request=VNRecognizeTextRequest()
 request.recognitionLevel = .accurate
 request.usesLanguageCorrection = false
 request.automaticallyDetectsLanguage = true
 try VNImageRequestHandler(url:url,options:[:]).perform([request])
 let lines=(request.results ?? []).compactMap {observation -> Line? in
  guard let candidate=observation.topCandidates(1).first,!candidate.string.isEmpty else{return nil}
  let box=observation.boundingBox
  return Line(text:candidate.string,rect:[Double(box.minX),Double(1-box.maxY),Double(box.maxX),Double(1-box.minY)],confidence:candidate.confidence)
 }.sorted {abs($0.rect[1]-$1.rect[1]) < 0.008 ? $0.rect[0] < $1.rect[0] : $0.rect[1] < $1.rect[1]}
 let data=try JSONEncoder().encode(Result(engine:"system",lines:lines))
 FileHandle.standardOutput.write(data)
}catch{
 FileHandle.standardError.write(Data(error.localizedDescription.utf8));exit(1)
}
