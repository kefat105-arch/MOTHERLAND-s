package com.motherland.app.ime

import android.graphics.Color

data class NativeGlassSkin(
    val id: String,
    val shellBg: Int,
    val keyBg: Int,
    val fnKeyBg: Int,
    val accentBg: Int,
    val accentText: Int,
    val borderStroke: Int,
    val keyText: Int
)

data class NativeKeyboardLanguage(
    val id: String,
    val flag: String,
    val nativeName: String,
    val spaceLabel: String,
    val isPhoneticAvro: Boolean = false,
    val isHangul: Boolean = false,
    val rtl: Boolean = false,
    val digits: List<String>,
    val rows: List<List<String>>,
    val shiftRows: List<List<String>>? = null,
    val suggestions: List<String>,
    val longPress: Map<String, List<String>> = emptyMap()
)

data class NativeFireEmoji(
    val id: String,
    val label: String,
    val glyph: String,
    val assetPath: String
)

object MotherlandKeyboardData {

    val SKINS: Map<String, NativeGlassSkin> = mapOf(
        "crystal-frost" to NativeGlassSkin(
            id = "crystal-frost",
            shellBg = Color.argb(218, 22, 30, 48),
            keyBg = Color.argb(46, 255, 255, 255),
            fnKeyBg = Color.argb(128, 15, 23, 42),
            accentBg = Color.rgb(31, 110, 108),
            accentText = Color.WHITE,
            borderStroke = Color.argb(95, 255, 255, 255),
            keyText = Color.WHITE
        ),
        "smoked-obsidian" to NativeGlassSkin(
            id = "smoked-obsidian",
            shellBg = Color.argb(232, 9, 13, 22),
            keyBg = Color.argb(34, 255, 255, 255),
            fnKeyBg = Color.argb(22, 255, 255, 255),
            accentBg = Color.rgb(217, 165, 32),
            accentText = Color.rgb(11, 15, 23),
            borderStroke = Color.argb(65, 255, 255, 255),
            keyText = Color.WHITE
        ),
        "aurora-ice" to NativeGlassSkin(
            id = "aurora-ice",
            shellBg = Color.argb(220, 14, 27, 51),
            keyBg = Color.argb(44, 186, 230, 253),
            fnKeyBg = Color.argb(105, 30, 58, 138),
            accentBg = Color.rgb(2, 132, 199),
            accentText = Color.WHITE,
            borderStroke = Color.argb(105, 125, 211, 252),
            keyText = Color.rgb(240, 249, 255)
        ),
        "emerald-glass" to NativeGlassSkin(
            id = "emerald-glass",
            shellBg = Color.argb(220, 12, 33, 30),
            keyBg = Color.argb(44, 167, 243, 208),
            fnKeyBg = Color.argb(115, 6, 78, 59),
            accentBg = Color.rgb(16, 185, 129),
            accentText = Color.rgb(5, 46, 22),
            borderStroke = Color.argb(105, 110, 231, 183),
            keyText = Color.rgb(236, 253, 245)
        )
    )

    private val LATIN_DIGITS = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "0")
    private val BANGLA_DIGITS = listOf("১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯", "০")
    private val ARABIC_DIGITS = listOf("١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩", "٠")
    private val DEVANAGARI_DIGITS = listOf("१", "२", "३", "४", "५", "६", "७", "८", "९", "०")

    private val QWERTY_LOW = listOf(
        listOf("q", "w", "e", "r", "t", "y", "u", "i", "o", "p"),
        listOf("a", "s", "d", "f", "g", "h", "j", "k", "l"),
        listOf("z", "x", "c", "v", "b", "n", "m")
    )
    private val QWERTY_UP = listOf(
        listOf("Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"),
        listOf("A", "S", "D", "F", "G", "H", "J", "K", "L"),
        listOf("Z", "X", "C", "V", "B", "N", "M")
    )

    val LANGUAGES: List<NativeKeyboardLanguage> = listOf(
        NativeKeyboardLanguage(
            id = "bn-avro",
            flag = "🇧🇩",
            nativeName = "বাংলা · অভ্র",
            spaceLabel = "বাংলা (Avro)",
            isPhoneticAvro = true,
            digits = BANGLA_DIGITS,
            rows = QWERTY_LOW,
            shiftRows = QWERTY_UP,
            suggestions = listOf("আমি", "তুমি", "বাংলাদেশ", "ভালোবাসি", "কেমন", "ধন্যবাদ"),
            longPress = mapOf(
                "a" to listOf("আ", "া", "অ"),
                "i" to listOf("ই", "ঈ", "ি", "ী"),
                "u" to listOf("উ", "ঊ", "ু", "ূ"),
                "o" to listOf("ও", "ঔ", "ো", "ৌ")
            )
        ),
        NativeKeyboardLanguage(
            id = "bn-provat",
            flag = "🇧🇩",
            nativeName = "বাংলা · বর্ণমালা",
            spaceLabel = "বাংলা",
            digits = BANGLA_DIGITS,
            rows = listOf(
                listOf("অ", "আ", "ই", "উ", "এ", "ক", "খ", "গ", "চ", "জ"),
                listOf("ত", "থ", "দ", "ধ", "ন", "প", "ফ", "ব", "ভ", "ম"),
                listOf("র", "ল", "শ", "স", "হ", "া", "ি", "ু", "ে", "ো")
            ),
            shiftRows = listOf(
                listOf("ঈ", "ঊ", "ঋ", "ঐ", "ঔ", "ঙ", "ঘ", "ছ", "ঝ", "ঞ"),
                listOf("ট", "ঠ", "ড", "ঢ", "ণ", "য়", "ড়", "ঢ়", "ষ", "ং"),
                listOf("ী", "ূ", "ৃ", "ৈ", "ৌ", "্", "ৎ", "ঃ", "ঁ", "।")
            ),
            suggestions = listOf("বাংলা", "সালাম", "ধন্যবাদ", "সুন্দর", "আমার")
        ),
        NativeKeyboardLanguage(
            id = "en-us",
            flag = "🇺🇸",
            nativeName = "English (US)",
            spaceLabel = "English (US)",
            digits = LATIN_DIGITS,
            rows = QWERTY_LOW,
            shiftRows = QWERTY_UP,
            suggestions = listOf("the", "and", "you", "hello", "thanks", "motherland"),
            longPress = mapOf(
                "a" to listOf("á", "à", "â", "ä", "ã"),
                "e" to listOf("é", "è", "ê", "ë"),
                "n" to listOf("ñ", "ń"),
                "o" to listOf("ó", "ò", "ô", "ö")
            )
        ),
        NativeKeyboardLanguage(
            id = "ar",
            flag = "🇸🇦",
            nativeName = "العربية",
            spaceLabel = "العربية",
            rtl = true,
            digits = ARABIC_DIGITS,
            rows = listOf(
                listOf("ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج"),
                listOf("ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "ط"),
                listOf("ئ", "ء", "ؤ", "ر", "لا", "ى", "ة", "و", "ز", "ظ")
            ),
            suggestions = listOf("السلام عليكم", "مرحبا", "شكرا", "إن شاء الله")
        ),
        NativeKeyboardLanguage(
            id = "hi",
            flag = "🇮🇳",
            nativeName = "हिन्दी",
            spaceLabel = "हिन्दी",
            digits = DEVANAGARI_DIGITS,
            rows = listOf(
                listOf("अ", "आ", "इ", "उ", "ए", "क", "ख", "ग", "च", "ज"),
                listOf("त", "थ", "द", "ध", "न", "प", "फ", "ब", "भ", "म"),
                listOf("य", "र", "ल", "व", "श", "स", "ह", "ा", "ि", "ो")
            ),
            suggestions = listOf("नमस्ते", "धन्यवाद", "भारत", "अच्छा")
        ),
        NativeKeyboardLanguage(
            id = "ur",
            flag = "🇵🇰",
            nativeName = "اردو",
            spaceLabel = "اردو",
            rtl = true,
            digits = ARABIC_DIGITS,
            rows = listOf(
                listOf("ق", "و", "ع", "ر", "ت", "ے", "ء", "ی", "ہ", "پ"),
                listOf("ا", "س", "د", "ف", "گ", "ح", "ج", "ک", "ل"),
                listOf("ز", "ش", "چ", "ط", "ب", "ن", "م")
            ),
            suggestions = listOf("السلام علیکم", "شکریہ", "پاکستان")
        ),
        NativeKeyboardLanguage(
            id = "es",
            flag = "🇪🇸",
            nativeName = "Español",
            spaceLabel = "Español",
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("q", "w", "e", "r", "t", "y", "u", "i", "o", "p"),
                listOf("a", "s", "d", "f", "g", "h", "j", "k", "l", "ñ"),
                listOf("z", "x", "c", "v", "b", "n", "m")
            ),
            shiftRows = QWERTY_UP,
            suggestions = listOf("hola", "gracias", "buenos días", "amigo")
        ),
        NativeKeyboardLanguage(
            id = "fr",
            flag = "🇫🇷",
            nativeName = "Français",
            spaceLabel = "Français",
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("a", "z", "e", "r", "t", "y", "u", "i", "o", "p"),
                listOf("q", "s", "d", "f", "g", "h", "j", "k", "l", "m"),
                listOf("w", "x", "c", "v", "b", "n", "é")
            ),
            suggestions = listOf("bonjour", "merci", "super", "génial")
        ),
        NativeKeyboardLanguage(
            id = "de",
            flag = "🇩🇪",
            nativeName = "Deutsch",
            spaceLabel = "Deutsch",
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("q", "w", "e", "r", "t", "z", "u", "i", "o", "p", "ü"),
                listOf("a", "s", "d", "f", "g", "h", "j", "k", "l", "ö", "ä"),
                listOf("y", "x", "c", "v", "b", "n", "m", "ß")
            ),
            suggestions = listOf("hallo", "danke", "guten tag", "wunderbar")
        ),
        NativeKeyboardLanguage(
            id = "ru",
            flag = "🇷🇺",
            nativeName = "Русский",
            spaceLabel = "Русский",
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("й", "ц", "у", "к", "е", "н", "г", "ш", "щ", "з", "х"),
                listOf("ф", "ы", "в", "а", "п", "р", "о", "л", "д", "ж", "э"),
                listOf("я", "ч", "с", "м", "и", "т", "ь", "б", "ю")
            ),
            suggestions = listOf("привет", "спасибо", "хорошо")
        ),
        NativeKeyboardLanguage(
            id = "ko",
            flag = "🇰🇷",
            nativeName = "한국어",
            spaceLabel = "한국어",
            isHangul = true,
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("ㅂ", "ㅈ", "ㄷ", "ㄱ", "ㅅ", "ㅛ", "ㅕ", "ㅑ", "ㅐ", "ㅔ"),
                listOf("ㅁ", "ㄴ", "ㅇ", "ㄹ", "ㅎ", "ㅗ", "ㅓ", "ㅏ", "ㅣ"),
                listOf("ㅋ", "ㅌ", "ㅊ", "ㅍ", "ㅠ", "ㅜ", "ㅡ")
            ),
            suggestions = listOf("안녕하세요", "감사합니다", "사랑해요")
        ),
        NativeKeyboardLanguage(
            id = "ja-kana",
            flag = "🇯🇵",
            nativeName = "日本語",
            spaceLabel = "日本語",
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("あ", "い", "う", "え", "お", "か", "き", "く", "け", "こ"),
                listOf("さ", "し", "す", "せ", "そ", "た", "ち", "つ", "て", "と"),
                listOf("な", "に", "ぬ", "ね", "の", "は", "ま", "や", "ら", "わ")
            ),
            suggestions = listOf("こんにちは", "ありがとう", "はい")
        ),
        NativeKeyboardLanguage(
            id = "tr",
            flag = "🇹🇷",
            nativeName = "Türkçe",
            spaceLabel = "Türkçe",
            digits = LATIN_DIGITS,
            rows = listOf(
                listOf("q", "w", "e", "r", "t", "y", "u", "ı", "o", "p", "ğ", "ü"),
                listOf("a", "s", "d", "f", "g", "h", "j", "k", "l", "ş", "i"),
                listOf("z", "x", "c", "v", "b", "n", "m", "ö", "ç")
            ),
            suggestions = listOf("merhaba", "teşekkürler", "güzel")
        ),
        NativeKeyboardLanguage(
            id = "pt",
            flag = "🇧🇷",
            nativeName = "Português",
            spaceLabel = "Português",
            digits = LATIN_DIGITS,
            rows = QWERTY_LOW,
            suggestions = listOf("olá", "obrigado", "tudo bem")
        )
    )

    val UNICODE_EMOJIS: List<String> = listOf(
        "😀", "😂", "🤣", "😊", "🥰", "😍", "🤩", "😘",
        "😎", "🥳", "🤔", "😢", "😭", "😡", "🤯", "🤗",
        "👍", "👏", "🙌", "🫶", "🤝", "🙏", "💪", "✌️",
        "❤️", "🧡", "💚", "💙", "💜", "❤️‍🔥", "💖", "💋",
        "🔥", "✨", "🌟", "⚡", "❄️", "🌈", "🌙", "☀️",
        "🐯", "🦁", "🦋", "🌹", "🍕", "🍛", "☕", "🎂",
        "⚽", "🏏", "🎮", "🏆", "🚀", "💎", "👑", "✅",
        "🇧🇩", "🇮🇳", "🇵🇰", "🇺🇸", "🇬🇧", "🇸🇦", "🇯🇵", "🇰🇷"
    )

    val FIRE_STICKERS: List<NativeFireEmoji> = listOf(
        NativeFireEmoji("react_like", "Fire Like", "👍🔥", "reactions/like.png"),
        NativeFireEmoji("react_love", "Fire Love", "❤️🔥", "reactions/love.png"),
        NativeFireEmoji("react_haha", "Fire Haha", "😂🔥", "reactions/haha.png"),
        NativeFireEmoji("react_wow", "Fire Wow", "🤩🔥", "reactions/wow.png"),
        NativeFireEmoji("react_care", "Fire Care", "🫶🔥", "reactions/care.png"),
        NativeFireEmoji("react_cool", "Fire Cool", "😎🔥", "reactions/cool.png"),
        NativeFireEmoji("react_sad", "Fire Sad", "😢🔥", "reactions/sad.png"),
        NativeFireEmoji("react_angry", "Fire Angry", "😡🔥", "reactions/angry.png"),
        NativeFireEmoji("exp_01", "Happy Flame", "😊🔥", "expressions/exp_01.png"),
        NativeFireEmoji("exp_02", "Blush Flame", "🥰🔥", "expressions/exp_02.png"),
        NativeFireEmoji("exp_04", "Big Grin Flame", "😁🔥", "expressions/exp_04.png"),
        NativeFireEmoji("exp_07", "Wink Flame", "😉🔥", "expressions/exp_07.png"),
        NativeFireEmoji("exp_12", "Kiss Flame", "😘🔥", "expressions/exp_12.png"),
        NativeFireEmoji("love_02", "Blowing Kiss", "😘🔥", "love/love_02.png"),
        NativeFireEmoji("love_08", "Besties Hug", "🤗🔥", "love/love_08.png"),
        NativeFireEmoji("act_03", "Yay Hearts", "🥳🔥", "actions/act_03.png"),
        NativeFireEmoji("act_11", "Party Dance", "💃🔥", "actions/act_11.png"),
        NativeFireEmoji("act_16", "Fire Breath", "🐉🔥", "actions/act_16.png"),
        NativeFireEmoji("prop_18", "Wishing Star", "🌟🔥", "props/prop_18.png"),
        NativeFireEmoji("sport_01", "Soccer Fire", "⚽🔥", "sports/sport_01.png"),
        NativeFireEmoji("sport_04", "Basket Fire", "🏀🔥", "sports/sport_04.png")
    )

    private val AVRO_WORDS = mapOf(
        "ami" to "আমি",
        "amra" to "আমরা",
        "amar" to "আমার",
        "tumi" to "তুমি",
        "tomar" to "তোমার",
        "apni" to "আপনি",
        "bangla" to "বাংলা",
        "bangladesh" to "বাংলাদেশ",
        "motherland" to "মাদারল্যান্ড",
        "valo" to "ভালো",
        "bhalo" to "ভালো",
        "valobashi" to "ভালোবাসি",
        "kemon" to "কেমন",
        "kmn" to "কেমন",
        "aso" to "আছো",
        "acho" to "আছো",
        "achi" to "আছি",
        "ache" to "আছে",
        "nai" to "নাই",
        "dhonnobad" to "ধন্যবাদ",
        "salam" to "সালাম",
        "allah" to "আল্লাহ",
        "bondhu" to "বন্ধু",
        "sundor" to "সুন্দর",
        "onek" to "অনেক"
    )

    private val BN_CONS = listOf(
        "kkh" to "ক্ষ", "ch" to "চ", "Ch" to "ছ", "jh" to "ঝ", "kh" to "খ",
        "gh" to "ঘ", "Th" to "ঠ", "Dh" to "ঢ", "th" to "ত", "dh" to "দ",
        "ph" to "ফ", "bh" to "ভ", "sh" to "শ", "Sh" to "ষ", "ng" to "ং",
        "k" to "ক", "g" to "গ", "c" to "চ", "j" to "জ", "T" to "ট",
        "D" to "ড", "N" to "ণ", "t" to "ত", "d" to "দ", "n" to "ন",
        "p" to "প", "f" to "ফ", "b" to "ব", "v" to "ভ", "m" to "ম",
        "z" to "য", "r" to "র", "l" to "ল", "S" to "ষ", "s" to "স",
        "h" to "হ", "y" to "য়"
    )

    private val BN_VOW = listOf(
        Triple("ou", "ঔ", "ৌ"), Triple("oi", "ঐ", "ৈ"), Triple("aa", "আ", "া"),
        Triple("ee", "ঈ", "ী"), Triple("oo", "উ", "ু"), Triple("a", "আ", "া"),
        Triple("i", "ই", "ি"), Triple("I", "ঈ", "ী"), Triple("u", "উ", "ু"),
        Triple("U", "ঊ", "ূ"), Triple("e", "এ", "ে"), Triple("O", "ও", "ো"),
        Triple("o", "অ", "")
    )

    fun transliterateAvro(raw: String): String {
        val low = raw.lowercase()
        AVRO_WORDS[low]?.let { if (raw == low) return it }
        var i = 0
        val out = StringBuilder()
        var prevCons = false
        while (i < raw.length) {
            val rest = raw.substring(i)
            var matched = false
            for ((pat, standalone, kar) in BN_VOW) {
                if (rest.startsWith(pat)) {
                    out.append(if (prevCons) kar else standalone)
                    prevCons = false
                    i += pat.length
                    matched = true
                    break
                }
            }
            if (matched) continue
            for ((pat, ch) in BN_CONS) {
                if (rest.startsWith(pat)) {
                    out.append(ch)
                    prevCons = ch != "ং" && ch != "য়"
                    i += pat.length
                    matched = true
                    break
                }
            }
            if (matched) continue
            out.append(raw[i])
            prevCons = false
            i += 1
        }
        return out.toString()
    }
}
