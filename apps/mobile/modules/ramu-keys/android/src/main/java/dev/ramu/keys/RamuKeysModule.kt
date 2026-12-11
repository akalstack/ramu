package dev.ramu.keys

import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.View
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Lets a hardware keyboard send from the message box, as on the desktop: Enter sends and Ctrl-Enter (or Meta-Enter)
 * takes the alternate send. Shift-Enter and Alt-Enter still start a new line, and an on-screen keyboard's Enter is
 * left to the field.
 */
class RamuKeysModule : Module() {
  private var listening = false

  override fun definition() = ModuleDefinition {
    Name("RamuKeys")
    Events("onKey")

    OnStartObserving { listening = true }
    OnStopObserving { listening = false }

    /** Watches the text field with this view tag; false when no such view is mounted. */
    AsyncFunction("watch") { tag: Int ->
      val view = appContext.findView<View>(tag) ?: return@AsyncFunction false
      view.post { watch(view) }
      true
    }
  }

  private fun watch(view: View) {
    view.setOnKeyListener { _, code, event ->
      if (!listening || !sends(code, event)) return@setOnKeyListener false
      if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
        sendEvent("onKey", mapOf("command" to (event.isCtrlPressed || event.isMetaPressed)))
      }
      // The key's down and up are both taken, so the field never adds the line.
      true
    }
  }

  private fun sends(code: Int, event: KeyEvent): Boolean {
    if (code != KeyEvent.KEYCODE_ENTER && code != KeyEvent.KEYCODE_NUMPAD_ENTER) return false
    if (event.isShiftPressed || event.isAltPressed) return false
    val device = event.device ?: return false
    return !device.isVirtual && event.deviceId != KeyCharacterMap.VIRTUAL_KEYBOARD
  }
}
