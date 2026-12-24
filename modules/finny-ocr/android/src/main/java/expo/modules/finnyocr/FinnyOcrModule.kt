package expo.modules.finnyocr

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** On-device text recognition with ML Kit. Returns one entry per text line, with its box in image pixels. */
class FinnyOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FinnyOcr")

    AsyncFunction("recognize") { uri: String, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val parsed = Uri.parse(uri)
      // Only local images: the app never asks this module to read anything remote.
      require(parsed.scheme == "file" || parsed.scheme == "content") { "Unsupported image URI" }

      // fromFilePath applies the EXIF rotation.
      val image = InputImage.fromFilePath(context, parsed)
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { result -> promise.resolve(toLines(result)) }
        .addOnFailureListener { error -> promise.reject("ERR_OCR", "Text recognition failed", error) }
        .addOnCompleteListener { recognizer.close() }
    }
  }

  private fun toLines(result: Text): List<Map<String, Any>> =
    result.textBlocks.flatMap { it.lines }.mapNotNull { line ->
      line.boundingBox?.let { box ->
        mapOf(
          "text" to line.text,
          "x" to box.left,
          "y" to box.top,
          "w" to box.width(),
          "h" to box.height()
        )
      }
    }
}
