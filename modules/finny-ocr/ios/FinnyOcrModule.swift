import ExpoModulesCore
import ImageIO
import Vision

/** On-device text recognition with Apple Vision. Returns one entry per text line, with its box in image pixels. */
public class FinnyOcrModule: Module {
  // Long receipts need the height: downscaling much further loses small print.
  private let maxPixelSize = 4000

  public func definition() -> ModuleDefinition {
    Name("FinnyOcr")

    AsyncFunction("recognize") { (uri: URL) throws -> [[String: Any]] in
      // Only local images: the app never asks this module to read anything remote.
      guard uri.isFileURL else { throw UnreadableImageException() }

      let image = try self.loadUprightImage(uri)
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      // Language correction "fixes" merchant names and amounts, so it stays off.
      request.usesLanguageCorrection = false
      request.automaticallyDetectsLanguage = true

      try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])

      let width = Double(image.width)
      let height = Double(image.height)
      return (request.results ?? []).compactMap { observation -> [String: Any]? in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox
        // Vision uses normalised coordinates with a bottom-left origin.
        return [
          "text": candidate.string,
          "x": Double(box.minX) * width,
          "y": (1 - Double(box.maxY)) * height,
          "w": Double(box.width) * width,
          "h": Double(box.height) * height
        ]
      }
    }
  }

  /** Decodes with the EXIF orientation already applied. */
  private func loadUprightImage(_ url: URL) throws -> CGImage {
    let options = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixelSize
    ] as CFDictionary
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options)
    else {
      throw UnreadableImageException()
    }
    return image
  }
}

internal final class UnreadableImageException: Exception {
  override var reason: String { "The image could not be read" }
}
