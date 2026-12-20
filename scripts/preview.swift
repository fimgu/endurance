// Optional development smoke test. Never compiled into Endurance.
import Foundation
import FoundationModels

guard case .available = SystemLanguageModel.default.availability else {
    FileHandle.standardError.write(Data("On-device language model unavailable.\n".utf8))
    exit(1)
}
if CommandLine.arguments.contains("--check") { exit(0) }

let history = FileHandle.standardInput.readDataToEndOfFile()
let prompt = String(decoding: history, as: UTF8.self)
let session = LanguageModelSession(instructions: """
    Answer the user's latest message using the preceding conversation for context.
    You have no tools or access to the user's files.
    """)
var previous = ""
for try await partial in session.streamResponse(to: prompt) {
    let current = partial.content
    guard current.hasPrefix(previous) else { continue }
    FileHandle.standardOutput.write(Data(current.utf8.dropFirst(previous.utf8.count)))
    previous = current
}
