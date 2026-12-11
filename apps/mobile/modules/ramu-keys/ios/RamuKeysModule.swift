import ExpoModulesCore
import UIKit

/// Lets a hardware keyboard send from the message box, as on the desktop: Enter sends and Command-Enter takes the
/// alternate send (queue or steer the other way, or send and open the next thread waiting). Shift-Enter and Option-Enter
/// still start a new line, an on-screen keyboard is untouched, and so is every other text field.
public class RamuKeysModule: Module {
  fileprivate static weak var listening: RamuKeysModule?
  /// The message box JS asked for; only a text field inside it takes the keys.
  fileprivate static weak var watched: UIView?
  private static var installed = false
  private static let enter = NSSelectorFromString("ramuKeysEnter:")
  private static let commandEnter = NSSelectorFromString("ramuKeysCommandEnter:")

  public func definition() -> ModuleDefinition {
    Name("RamuKeys")
    Events("onKey")

    OnCreate { DispatchQueue.main.async { Self.install() } }
    OnStartObserving { Self.listening = self }
    OnStopObserving { if Self.listening === self { Self.listening = nil } }

    /// Watches the text field with this view tag; false when no such view is mounted.
    AsyncFunction("watch") { (tag: Int) -> Bool in
      guard let view = self.appContext?.findView(withTag: tag, ofType: UIView.self) else { return false }
      Self.watched = view
      return true
    }.runOnQueue(.main)
  }

  /// The commands a focused field offers: none outside the watched message box, or while a word is still being
  /// composed (an input method's Enter confirms it).
  fileprivate static func commands(for field: AnyObject) -> [UIKeyCommand] {
    guard listening != nil, let watched, let view = field as? UIView, view.isDescendant(of: watched) else { return [] }
    if let input = field as? UITextInput, input.markedTextRange != nil { return [] }
    return [command(modifiers: [], action: enter), command(modifiers: .command, action: commandEnter)]
  }

  private static func command(modifiers: UIKeyModifierFlags, action: Selector) -> UIKeyCommand {
    let command = UIKeyCommand(input: "\r", modifierFlags: modifiers, action: action)
    // A text view's own Return would otherwise insert a line before the command is asked.
    command.wantsPriorityOverSystemBehavior = true
    return command
  }

  fileprivate static func send(command: Bool) {
    listening?.sendEvent("onKey", ["command": command])
  }

  /// Adds the commands to React Native's two text field classes once; each keeps its own commands.
  private static func install() {
    guard !installed else { return }
    installed = true
    for name in ["RCTUITextView", "RCTUITextField"] {
      guard let cls = NSClassFromString(name) else { continue }
      addKeyCommands(cls)
      addAction(cls, enter, command: false)
      addAction(cls, commandEnter, command: true)
    }
  }

  private static func addKeyCommands(_ cls: AnyClass) {
    let selector = #selector(getter: UIResponder.keyCommands)
    guard let inherited = class_getInstanceMethod(cls, selector) else { return }
    typealias Commands = @convention(c) (AnyObject, Selector) -> [UIKeyCommand]?
    let original = unsafeBitCast(method_getImplementation(inherited), to: Commands.self)
    let block: @convention(block) (AnyObject) -> [UIKeyCommand]? = { this in
      let own = commands(for: this)
      let rest = original(this, selector)
      return own.isEmpty ? rest : own + (rest ?? [])
    }
    let implementation = imp_implementationWithBlock(block)
    // Added on the class itself when it only inherits keyCommands, so no other UIKit field changes.
    if !class_addMethod(cls, selector, implementation, method_getTypeEncoding(inherited)) {
      method_setImplementation(inherited, implementation)
    }
  }

  private static func addAction(_ cls: AnyClass, _ selector: Selector, command: Bool) {
    let block: @convention(block) (AnyObject, Any?) -> Void = { _, _ in send(command: command) }
    class_addMethod(cls, selector, imp_implementationWithBlock(block), "v@:@")
  }
}
