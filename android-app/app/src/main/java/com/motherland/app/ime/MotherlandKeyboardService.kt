package com.motherland.app.ime

import android.content.ClipDescription
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.inputmethodservice.InputMethodService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.FileProvider
import androidx.core.view.inputmethod.EditorInfoCompat
import androidx.core.view.inputmethod.InputConnectionCompat
import androidx.core.view.inputmethod.InputContentInfoCompat
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class MotherlandKeyboardService : InputMethodService() {

    private lateinit var prefs: SharedPreferences
    private var rootContainer: LinearLayout? = null
    private var skinId: String = "crystal-frost"
    private var activeLangId: String = "bn-avro"
    private var isShiftOn: Boolean = false
    private var isSymbols: Boolean = false
    private var isEmojiPanel: Boolean = false
    private var isFireEmojiTab: Boolean = true
    private var isLanguagePanel: Boolean = false
    private var showNumberRow: Boolean = true
    private var hapticEnabled: Boolean = true
    private var glassAlphaPercent: Int = 82

    private var phoneticBuffer: String = ""
    private var phoneticCommittedLen: Int = 0

    private val repeatHandler = Handler(Looper.getMainLooper())
    private var backspaceRepeater: Runnable? = null

    private val prefListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
        loadSyncedPrefs()
        rebuildKeyboardUi()
    }

    override fun onCreate() {
        super.onCreate()
        prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.registerOnSharedPreferenceChangeListener(prefListener)
        loadSyncedPrefs()
    }

    override fun onDestroy() {
        prefs.unregisterOnSharedPreferenceChangeListener(prefListener)
        stopBackspaceRepeat()
        super.onDestroy()
    }

    override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
        super.onStartInputView(info, restarting)
        loadSyncedPrefs()
        phoneticBuffer = ""
        phoneticCommittedLen = 0
        rebuildKeyboardUi()
    }

    override fun onCreateInputView(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setPadding(dp(5), dp(6), dp(5), dp(10))
        }
        rootContainer = root
        rebuildKeyboardUi()
        return root
    }

    private fun loadSyncedPrefs() {
        val jsonRaw = prefs.getString(KEY_PREFS_JSON, null) ?: return
        try {
            val obj = JSONObject(jsonRaw)
            skinId = obj.optString("skin", skinId)
            activeLangId = obj.optString("activeLanguageId", activeLangId)
            showNumberRow = obj.optBoolean("showNumberRow", true)
            hapticEnabled = obj.optBoolean("hapticEnabled", true)
            glassAlphaPercent = obj.optInt("glassOpacity", 82).coerceIn(45, 96)
        } catch (_: Exception) {
            // Keep defaults on malformed JSON
        }
    }

    private fun currentLang(): NativeKeyboardLanguage {
        return MotherlandKeyboardData.LANGUAGES.firstOrNull { it.id == activeLangId }
            ?: MotherlandKeyboardData.LANGUAGES.first()
    }

    private fun currentSkin(): NativeGlassSkin {
        val base = MotherlandKeyboardData.SKINS[skinId]
            ?: MotherlandKeyboardData.SKINS["crystal-frost"]!!
        val alpha = ((glassAlphaPercent / 100f) * 255).toInt().coerceIn(115, 248)
        val tintedShell = Color.argb(
            alpha,
            Color.red(base.shellBg),
            Color.green(base.shellBg),
            Color.blue(base.shellBg)
        )
        return base.copy(shellBg = tintedShell)
    }

    private fun makeGlassDrawable(
        fillColor: Int,
        strokeColor: Int,
        radiusDp: Int = 10
    ): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(radiusDp).toFloat()
            setColor(fillColor)
            setStroke(dp(1), strokeColor)
        }
    }

    private fun rebuildKeyboardUi() {
        val root = rootContainer ?: return
        root.removeAllViews()
        val skin = currentSkin()
        val lang = currentLang()
        root.setBackgroundColor(skin.shellBg)

        // Top Specular Glass Rim + Tool & Suggestion Strip
        val topStrip = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        val stripRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(2), 0, dp(6))
        }

        stripRow.addView(makeTopChip("🔥 Fire", isEmojiPanel && isFireEmojiTab, skin) {
            hapticTick()
            if (isEmojiPanel && isFireEmojiTab) {
                isEmojiPanel = false
            } else {
                isEmojiPanel = true
                isFireEmojiTab = true
                isLanguagePanel = false
            }
            rebuildKeyboardUi()
        })

        stripRow.addView(makeTopChip("😀 Emoji", isEmojiPanel && !isFireEmojiTab, skin) {
            hapticTick()
            if (isEmojiPanel && !isFireEmojiTab) {
                isEmojiPanel = false
            } else {
                isEmojiPanel = true
                isFireEmojiTab = false
                isLanguagePanel = false
            }
            rebuildKeyboardUi()
        })

        stripRow.addView(makeTopChip("🌐 ${lang.flag}", isLanguagePanel, skin) {
            hapticTick()
            isLanguagePanel = !isLanguagePanel
            isEmojiPanel = false
            rebuildKeyboardUi()
        })

        stripRow.addView(makeTopChip("✨ Skin", false, skin) {
            hapticTick()
            val keys = MotherlandKeyboardData.SKINS.keys.toList()
            val nextIdx = (keys.indexOf(skinId) + 1) % keys.size
            skinId = keys[nextIdx]
            rebuildKeyboardUi()
        })

        if (!isEmojiPanel && !isLanguagePanel) {
            val previewList = if (lang.isPhoneticAvro && phoneticBuffer.isNotEmpty()) {
                listOf(MotherlandKeyboardData.transliterateAvro(phoneticBuffer)) + lang.suggestions.take(3)
            } else {
                lang.suggestions
            }
            for (word in previewList) {
                stripRow.addView(makeTopChip(word, false, skin) {
                    hapticTick()
                    commitSuggestedWord(word)
                })
            }
        }

        topStrip.addView(stripRow)
        root.addView(topStrip)

        when {
            isLanguagePanel -> buildLanguageDrawer(root, skin)
            isEmojiPanel -> buildEmojiDrawer(root, skin)
            else -> buildLetterKeyboard(root, lang, skin)
        }
    }

    private fun buildLetterKeyboard(
        root: LinearLayout,
        lang: NativeKeyboardLanguage,
        skin: NativeGlassSkin
    ) {
        if (showNumberRow && !isSymbols) {
            root.addView(buildKeyRow(lang.digits, skin, isCompact = true))
        }

        val activeRows = when {
            isSymbols -> listOf(
                listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "0"),
                listOf("@", "#", "৳", "$", "_", "&", "-", "+", "(", ")"),
                listOf("*", "\"", "'", ":", ";", "!", "?", "/", "\\")
            )
            isShiftOn && lang.shiftRows != null -> lang.shiftRows
            else -> lang.rows
        }

        root.addView(buildKeyRow(activeRows[0], skin))
        root.addView(buildKeyRow(activeRows[1], skin, horizontalPadDp = 10))

        // Row 3: Shift + Letters + Backspace
        val row3 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = rowParams()
        }
        val shiftBtn = makeActionKey(if (isShiftOn) "⇧" else "↑", 1.35f, skin, active = isShiftOn) {
            hapticTick()
            isShiftOn = !isShiftOn
            rebuildKeyboardUi()
        }
        row3.addView(shiftBtn)

        for (ch in activeRows[2]) {
            row3.addView(makeCharKey(ch, 1f, skin))
        }

        val bsBtn = makeBackspaceKey(1.4f, skin)
        row3.addView(bsBtn)
        root.addView(row3)

        // Row 4: ?123 · Globe · , · Spacebar · . · Enter
        val row4 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = rowParams()
        }
        row4.addView(makeActionKey(if (isSymbols) "ABC" else "?123", 1.3f, skin) {
            hapticTick()
            isSymbols = !isSymbols
            rebuildKeyboardUi()
        })
        row4.addView(makeActionKey("🌐", 1.0f, skin) {
            hapticTick()
            cycleLanguage()
        })
        row4.addView(makeActionKey(if (lang.rtl) "،" else ",", 0.9f, skin) {
            hapticTick()
            commitChar(if (lang.rtl) "،" else ",")
        })
        row4.addView(makeSpaceKey(lang, 3.6f, skin))
        row4.addView(makeActionKey(if (lang.id == "bn-provat") "।" else ".", 0.9f, skin) {
            hapticTick()
            commitChar(if (lang.id == "bn-provat") "।" else ".")
        })
        row4.addView(makeActionKey("↵", 1.4f, skin, isAccent = true) {
            hapticTick()
            phoneticBuffer = ""
            phoneticCommittedLen = 0
            currentInputConnection?.performEditorAction(
                currentInputEditorInfo?.imeOptions?.and(EditorInfo.IME_MASK_ACTION)
                    ?: EditorInfo.IME_ACTION_DONE
            ) ?: sendDownUpKeyEvents(android.view.KeyEvent.KEYCODE_ENTER)
        })
        root.addView(row4)
    }

    private fun buildEmojiDrawer(root: LinearLayout, skin: NativeGlassSkin) {
        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(190)
            )
        }
        val grid = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        if (isFireEmojiTab) {
            val cols = 5
            val items = MotherlandKeyboardData.FIRE_STICKERS
            var idx = 0
            while (idx < items.size) {
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    layoutParams = rowParams()
                }
                for (c in 0 until cols) {
                    if (idx < items.size) {
                        val sticker = items[idx]
                        row.addView(makeFireStickerKey(sticker, skin))
                        idx++
                    } else {
                        row.addView(View(this).apply {
                            layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f)
                        })
                    }
                }
                grid.addView(row)
            }
        } else {
            val cols = 8
            val items = MotherlandKeyboardData.UNICODE_EMOJIS
            var idx = 0
            while (idx < items.size) {
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    layoutParams = rowParams()
                }
                for (c in 0 until cols) {
                    if (idx < items.size) {
                        val emoji = items[idx]
                        row.addView(makeCharKey(emoji, 1f, skin))
                        idx++
                    }
                }
                grid.addView(row)
            }
        }

        scroll.addView(grid)
        root.addView(scroll)

        val bottomRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = rowParams()
        }
        bottomRow.addView(makeActionKey("ABC", 1.5f, skin) {
            isEmojiPanel = false
            rebuildKeyboardUi()
        })
        bottomRow.addView(makeSpaceKey(currentLang(), 3.2f, skin))
        bottomRow.addView(makeBackspaceKey(1.3f, skin))
        root.addView(bottomRow)
    }

    private fun buildLanguageDrawer(root: LinearLayout, skin: NativeGlassSkin) {
        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(210)
            )
        }
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        val langs = MotherlandKeyboardData.LANGUAGES
        var i = 0
        while (i < langs.size) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = rowParams()
            }
            for (c in 0 until 2) {
                if (i < langs.size) {
                    val l = langs[i]
                    val isSelected = l.id == activeLangId
                    val btn = TextView(this).apply {
                        text = "${l.flag} ${l.nativeName}"
                        textSize = 13f
                        setTypeface(typeface, Typeface.BOLD)
                        setTextColor(if (isSelected) skin.accentText else skin.keyText)
                        gravity = Gravity.CENTER_VERTICAL
                        setPadding(dp(12), dp(10), dp(12), dp(10))
                        background = makeGlassDrawable(
                            if (isSelected) skin.accentBg else skin.keyBg,
                            skin.borderStroke,
                            10
                        )
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                            setMargins(dp(3), dp(3), dp(3), dp(3))
                        }
                        setOnClickListener {
                            hapticTick()
                            activeLangId = l.id
                            isLanguagePanel = false
                            phoneticBuffer = ""
                            phoneticCommittedLen = 0
                            rebuildKeyboardUi()
                        }
                    }
                    row.addView(btn)
                    i++
                }
            }
            list.addView(row)
        }
        scroll.addView(list)
        root.addView(scroll)
    }

    private fun buildKeyRow(
        chars: List<String>,
        skin: NativeGlassSkin,
        isCompact: Boolean = false,
        horizontalPadDp: Int = 0
    ): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(horizontalPadDp), 0, dp(horizontalPadDp), 0)
            layoutParams = rowParams()
        }
        for (ch in chars) {
            row.addView(makeCharKey(ch, 1f, skin, heightDp = if (isCompact) 34 else 44))
        }
        return row
    }

    private fun makeCharKey(
        ch: String,
        weight: Float,
        skin: NativeGlassSkin,
        heightDp: Int = 44
    ): TextView {
        return TextView(this).apply {
            text = ch
            textSize = 17f
            setTextColor(skin.keyText)
            gravity = Gravity.CENTER
            background = makeGlassDrawable(skin.keyBg, skin.borderStroke, 10)
            layoutParams = LinearLayout.LayoutParams(0, dp(heightDp), weight).apply {
                setMargins(dp(2), dp(3), dp(2), dp(3))
            }
            setOnClickListener {
                hapticTick()
                commitChar(ch)
            }
        }
    }

    private fun makeFireStickerKey(sticker: NativeFireEmoji, skin: NativeGlassSkin): TextView {
        return TextView(this).apply {
            text = sticker.glyph
            textSize = 18f
            setTextColor(skin.keyText)
            gravity = Gravity.CENTER
            background = makeGlassDrawable(skin.keyBg, skin.borderStroke, 10)
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply {
                setMargins(dp(2), dp(3), dp(2), dp(3))
            }
            setOnClickListener {
                hapticTick()
                sendFireStickerOrGlyph(sticker)
            }
        }
    }

    private fun makeActionKey(
        label: String,
        weight: Float,
        skin: NativeGlassSkin,
        active: Boolean = false,
        isAccent: Boolean = false,
        onClick: () -> Unit
    ): TextView {
        return TextView(this).apply {
            text = label
            textSize = 14f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(if (active || isAccent) skin.accentText else skin.keyText)
            gravity = Gravity.CENTER
            background = makeGlassDrawable(
                if (active || isAccent) skin.accentBg else skin.fnKeyBg,
                skin.borderStroke,
                10
            )
            layoutParams = LinearLayout.LayoutParams(0, dp(44), weight).apply {
                setMargins(dp(2), dp(3), dp(2), dp(3))
            }
            setOnClickListener { onClick() }
        }
    }

    private fun makeSpaceKey(
        lang: NativeKeyboardLanguage,
        weight: Float,
        skin: NativeGlassSkin
    ): TextView {
        var downX = 0f
        var movedCursor = false
        return TextView(this).apply {
            text = "${lang.flag} ${lang.spaceLabel}"
            textSize = 12f
            setTextColor(skin.keyText)
            gravity = Gravity.CENTER
            background = makeGlassDrawable(skin.keyBg, skin.borderStroke, 10)
            layoutParams = LinearLayout.LayoutParams(0, dp(44), weight).apply {
                setMargins(dp(2), dp(3), dp(2), dp(3))
            }
            setOnTouchListener { _, event ->
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        downX = event.x
                        movedCursor = false
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = event.x - downX
                        if (kotlin.math.abs(dx) > dp(14)) {
                            movedCursor = true
                            val ic = currentInputConnection
                            if (ic != null) {
                                val delta = if (dx > 0) 1 else -1
                                val before = ic.getTextBeforeCursor(50, 0)?.length ?: 0
                                if (delta < 0 && before > 0) {
                                    ic.sendKeyEvent(
                                        android.view.KeyEvent(
                                            android.view.KeyEvent.ACTION_DOWN,
                                            android.view.KeyEvent.KEYCODE_DPAD_LEFT
                                        )
                                    )
                                } else if (delta > 0) {
                                    ic.sendKeyEvent(
                                        android.view.KeyEvent(
                                            android.view.KeyEvent.ACTION_DOWN,
                                            android.view.KeyEvent.KEYCODE_DPAD_RIGHT
                                        )
                                    )
                                }
                            }
                            downX = event.x
                        }
                        true
                    }
                    MotionEvent.ACTION_UP -> {
                        if (!movedCursor) {
                            hapticTick()
                            phoneticBuffer = ""
                            phoneticCommittedLen = 0
                            currentInputConnection?.commitText(" ", 1)
                        }
                        true
                    }
                    else -> false
                }
            }
        }
    }

    private fun makeBackspaceKey(weight: Float, skin: NativeGlassSkin): TextView {
        return TextView(this).apply {
            text = "⌫"
            textSize = 17f
            setTextColor(skin.keyText)
            gravity = Gravity.CENTER
            background = makeGlassDrawable(skin.fnKeyBg, skin.borderStroke, 10)
            layoutParams = LinearLayout.LayoutParams(0, dp(44), weight).apply {
                setMargins(dp(2), dp(3), dp(2), dp(3))
            }
            setOnTouchListener { _, event ->
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        hapticTick()
                        performBackspace()
                        startBackspaceRepeat()
                        true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        stopBackspaceRepeat()
                        true
                    }
                    else -> false
                }
            }
        }
    }

    private fun makeTopChip(
        label: String,
        active: Boolean,
        skin: NativeGlassSkin,
        onClick: () -> Unit
    ): TextView {
        return TextView(this).apply {
            text = label
            textSize = 12f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(if (active) skin.accentText else skin.keyText)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            background = makeGlassDrawable(
                if (active) skin.accentBg else skin.fnKeyBg,
                skin.borderStroke,
                9
            )
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(dp(2), 0, dp(3), 0)
            }
            setOnClickListener { onClick() }
        }
    }

    private fun commitChar(ch: String) {
        val ic = currentInputConnection ?: return
        val lang = currentLang()
        if (lang.isPhoneticAvro && !isSymbols && ch.length == 1 && (ch[0].isLetter() || ch == ".")) {
            val nextBuf = phoneticBuffer + ch
            val converted = MotherlandKeyboardData.transliterateAvro(nextBuf)
            if (phoneticCommittedLen > 0) {
                ic.deleteSurroundingText(phoneticCommittedLen, 0)
            }
            ic.commitText(converted, 1)
            phoneticBuffer = nextBuf
            phoneticCommittedLen = converted.length
        } else {
            phoneticBuffer = ""
            phoneticCommittedLen = 0
            ic.commitText(ch, 1)
        }
        if (isShiftOn && !isSymbols) {
            isShiftOn = false
            rebuildKeyboardUi()
        } else if (lang.isPhoneticAvro) {
            rebuildKeyboardUi()
        }
    }

    private fun commitSuggestedWord(word: String) {
        val ic = currentInputConnection ?: return
        if (phoneticCommittedLen > 0) {
            ic.deleteSurroundingText(phoneticCommittedLen, 0)
            phoneticBuffer = ""
            phoneticCommittedLen = 0
        }
        ic.commitText("$word ", 1)
    }

    private fun performBackspace() {
        val ic = currentInputConnection ?: return
        val lang = currentLang()
        if (lang.isPhoneticAvro && phoneticBuffer.isNotEmpty()) {
            val nextBuf = phoneticBuffer.dropLast(1)
            if (phoneticCommittedLen > 0) {
                ic.deleteSurroundingText(phoneticCommittedLen, 0)
            }
            if (nextBuf.isEmpty()) {
                phoneticBuffer = ""
                phoneticCommittedLen = 0
            } else {
                val nextOut = MotherlandKeyboardData.transliterateAvro(nextBuf)
                ic.commitText(nextOut, 1)
                phoneticBuffer = nextBuf
                phoneticCommittedLen = nextOut.length
            }
            rebuildKeyboardUi()
            return
        }
        val selected = ic.getSelectedText(0)
        if (!selected.isNullOrEmpty()) {
            ic.commitText("", 1)
        } else {
            ic.deleteSurroundingText(1, 0)
        }
    }

    private fun sendFireStickerOrGlyph(sticker: NativeFireEmoji) {
        val ic = currentInputConnection ?: return
        val editor = currentInputEditorInfo
        val mimeTypes = if (editor != null) EditorInfoCompat.getContentMimeTypes(editor) else emptyArray()
        val supportsPng = mimeTypes.any { ClipDescription.compareMimeTypes(it, "image/png") }

        if (supportsPng && editor != null) {
            try {
                val file = ensureStickerPngFile(sticker)
                val uri = FileProvider.getUriForFile(
                    this,
                    "${packageName}.firestickerprovider",
                    file
                )
                val contentInfo = InputContentInfoCompat(
                    uri,
                    ClipDescription(sticker.label, arrayOf("image/png")),
                    null
                )
                val committed = InputConnectionCompat.commitContent(
                    ic,
                    editor,
                    contentInfo,
                    InputConnectionCompat.INPUT_CONTENT_GRANT_READ_URI_PERMISSION,
                    null
                )
                if (committed) return
            } catch (_: Exception) {
                // Fall back to rich glyph commit below
            }
        }
        ic.commitText("${sticker.glyph} ", 1)
    }

    private fun ensureStickerPngFile(sticker: NativeFireEmoji): File {
        val dir = File(cacheDir, "fire_stickers").apply { mkdirs() }
        val file = File(dir, "${sticker.id}.png")
        if (file.exists() && file.length() > 100) return file

        // Render high-contrast stylized Fire Sticker badge locally so offline commitContent always succeeds
        val size = 256
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(230, 30, 41, 59)
        }
        val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 8f
            color = Color.rgb(245, 158, 11)
        }
        val rect = RectF(16f, 16f, size - 16f, size - 16f)
        canvas.drawRoundRect(rect, 56f, 56f, bgPaint)
        canvas.drawRoundRect(rect, 56f, 56f, ringPaint)

        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 110f
            textAlign = Paint.Align.CENTER
            color = Color.WHITE
        }
        canvas.drawText(sticker.glyph, size / 2f, size / 2f + 38f, textPaint)

        FileOutputStream(file).use { out ->
            bmp.compress(Bitmap.CompressFormat.PNG, 95, out)
        }
        return file
    }

    private fun cycleLanguage() {
        val list = MotherlandKeyboardData.LANGUAGES
        val idx = list.indexOfFirst { it.id == activeLangId }.coerceAtLeast(0)
        activeLangId = list[(idx + 1) % list.size].id
        phoneticBuffer = ""
        phoneticCommittedLen = 0
        rebuildKeyboardUi()
    }

    private fun startBackspaceRepeat() {
        stopBackspaceRepeat()
        val runnable = object : Runnable {
            override fun run() {
                performBackspace()
                repeatHandler.postDelayed(this, 65)
            }
        }
        backspaceRepeater = runnable
        repeatHandler.postDelayed(runnable, 360)
    }

    private fun stopBackspaceRepeat() {
        backspaceRepeater?.let { repeatHandler.removeCallbacks(it) }
        backspaceRepeater = null
    }

    private fun hapticTick() {
        if (!hapticEnabled) return
        try {
            @Suppress("DEPRECATION")
            val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(10, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(10)
            }
        } catch (_: Exception) {
            // ignore
        }
    }

    private fun rowParams(): LinearLayout.LayoutParams {
        return LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        )
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val PREFS_NAME = "motherland_keyboard_prefs"
        const val KEY_PREFS_JSON = "keyboard_prefs_json"
    }
}
