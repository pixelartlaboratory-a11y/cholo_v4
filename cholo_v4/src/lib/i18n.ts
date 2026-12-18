import { useSyncExternalStore } from "react";

/**
 * The interface language: English or (casual, friendly) Farsi.
 *
 * Every text in the app is written in English and passed through `t()`. In Farsi mode `t()` looks the English text up in the
 * dictionary below; a text without an entry simply stays English, so nothing can ever go missing. A text with a number or a name
 * in it is a template — `t("Stacked · {n} cards", { n })` — and a finished English sentence that matches a template (the engine's
 * toasts are made that way) is translated as well. "cholo" is a name and is never translated.
 */

export type Lang = "en" | "fa";

const KEY = "cholo:lang";

function load(): Lang {
  try {
    return localStorage.getItem(KEY) === "fa" ? "fa" : "en";
  } catch {
    return "en";
  }
}

let lang: Lang = load();
const subs = new Set<() => void>();

function apply() {
  if (typeof document === "undefined") return;
  const r = document.documentElement;
  r.lang = lang;
  r.classList.toggle("lang-fa", lang === "fa");
}
apply();

export const getLang = (): Lang => lang;

export function setLang(l: Lang) {
  if (l === lang) return;
  lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
  apply();
  subs.forEach((f) => f());
}

export const toggleLang = () => setLang(lang === "fa" ? "en" : "fa");

/** a component that shows texts calls this: it renders again when the language changes */
export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => lang,
    () => "en" as Lang,
  );
}

/** the reading direction of the language (a Farsi text flows right to left) */
export const dirOf = (l: Lang): "rtl" | "ltr" => (l === "fa" ? "rtl" : "ltr");

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
/** 0-9 → ۰-۹ */
export const faDigits = (s: string) => s.replace(/\d/g, (d) => FA_DIGITS[+d]);
/** a number as it is written in the current language */
export const num = (n: number | string) => (lang === "fa" ? faDigits(String(n)) : String(n));

type Vars = Record<string, string | number>;

function fill(tpl: string, vars: Vars | undefined, fa: boolean): string {
  if (!vars) return tpl;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) return "";
    return fa && (typeof v === "number" || k === "n" || k === "pct") ? faDigits(String(v)) : String(v);
  });
}

/* ---------------------------------------------------------------------------------------------------------------------------
 * the Farsi dictionary: English text → casual, friendly Farsi
 * ------------------------------------------------------------------------------------------------------------------------- */

const FA: Record<string, string> = {
  /* main menu */
  "watch your thoughts": "افکار خود را تماشا کنید",
  "New board": "تخته‌ی جدید",
  "Load boards": "تخته‌های من",
  "Airboard - Control the board with your hands.": "ایربورد — تخته را با دستان خود کنترل کنید",
  "Airboard — control the board with your hands": "ایربورد — تخته را با دستان خود کنترل کنید",
  "Starting…": "در حال آماده‌سازی…",
  "Boards": "تخته‌ها",
  "Back": "بازگشت",
  "Open a .md file": "باز کردن فایل مارک‌داون",
  "No saved boards yet.": "هنوز تخته‌ای ذخیره نشده است.",
  "Delete “{name}”?": "«{name}» حذف شود؟",
  "Delete": "حذف",
  "Keep": "نگه‌داشتن",
  "Rename": "تغییر نام",
  "Save as .md file": "ذخیره به‌صورت فایل مارک‌داون",
  "1 card": "۱ کارت",
  "{n} cards": "{n} کارت",
  "Switch to Farsi": "تغییر زبان به فارسی",
  "Switch to English": "تغییر زبان به انگلیسی",
  "Language": "زبان",
  "English": "انگلیسی",
  "Untitled": "بدون عنوان",
  "Your boards are plain Markdown files that live on your device — no account, no cloud, no platform between you and your thoughts, inspired by Obsidian.":
    "تخته‌های شما فایل‌های مارک‌داونِ ساده‌ای روی دستگاه خودتان هستند؛ بدون حساب کاربری، بدون ابر و بدون واسطه میان شما و افکارتان — با الهام از ابسیدین.",
  "Camera permission was denied. Allow camera access in your browser and try again, or start a new board.":
    "اجازه‌ی استفاده از دوربین داده نشد. در مرورگر خود دسترسی به دوربین را مجاز کنید و دوباره تلاش کنید، یا یک تخته‌ی جدید شروع کنید.",
  "No camera was found on this device. You can start a new board instead.": "دوربینی روی این دستگاه یافت نشد. می‌توانید به‌جای آن یک تخته‌ی جدید شروع کنید.",
  "The hand-tracking model could not be downloaded. Check your connection and try again, or start a new board.":
    "مدل ردیابی دست بارگیری نشد. اتصال اینترنت خود را بررسی کنید و دوباره تلاش کنید، یا یک تخته‌ی جدید شروع کنید.",
  "Could not start the camera.": "راه‌اندازی دوربین ممکن نشد.",
  "That file could not be opened.": "باز کردن این فایل ممکن نشد.",
  "There is nothing to load in that file — it needs some text.": "در این فایل چیزی برای بارگذاری نیست — فایل باید کمی متن داشته باشد.",
  "That board could not be read.": "خواندن این تخته ممکن نشد.",

  /* the board */
  "Main menu": "منوی اصلی",
  "Board title": "عنوان تخته",
  "Bring the cards back": "بازگرداندن کارت‌ها",
  "Change colour": "تغییر رنگ",
  "Confirm delete": "تأیید حذف",
  "Send to the background": "انتقال به پس‌زمینه",
  "Bring to the foreground": "آوردن به پیش‌زمینه",
  "Make a group of the selected cards": "ساخت گروه از کارت‌های انتخاب‌شده",
  "Take the top card out of the group": "خارج کردن کارت بالایی از گروه",
  "Cancel the link": "لغو پیوند",
  "Link: put this under another card": "پیوند: قرار دادن این کارت زیر کارتی دیگر",
  "Ungroup": "جدا کردن گروه",
  "Close the group back into a deck": "بستن گروه و بازگشت به دسته",
  "Expand the group: see all its cards at once": "باز کردن گروه: دیدن همه‌ی کارت‌ها با یک نگاه",
  "Remove the highlight": "حذف برجسته‌سازی",
  "Highlight the selected text": "برجسته‌سازی متن انتخاب‌شده",
  "Group expanded": "گروه باز شد",
  "type...": "بنویس...",
  "Snap cards to each other": "چسبیدن کارت‌ها به هم",
  "Snapping on": "چسبیدن روشن شد",
  "Snapping off": "چسبیدن خاموش شد",
  "Group closed": "گروه بسته شد",
  "Fist · expand / close the group": "مشت · باز / بستن گروه",
  "Cancel": "انصراف",
  "Colour {color}": "رنگ {color}",
  "Click to rename": "برای تغییر نام کلیک کنید",
  "Group name": "نام گروه",
  "Group": "گروه",

  /* top-right buttons and the menu */
  "Menu": "منو",
  "Dark mode": "حالت تاریک",
  "Light mode": "حالت روشن",
  "Download": "دانلود",
  "Download board as .md file": "دانلود تخته به‌صورت فایل مارک‌داون",
  "Save to {file}": "ذخیره در {file}",
  "No hand": "دستی دیده نمی‌شود",
  "1 hand": "۱ دست",
  "2 hands": "۲ دست",
  "Zoom out": "کوچک‌نمایی",
  "Zoom in": "بزرگ‌نمایی",
  "{pct}%": "{pct}٪",
  "Reset view": "بازنشانی نما",
  "Tidy up": "مرتب‌سازی",
  "Put all cards away": "جمع کردن همه‌ی کارت‌ها",
  "Sound effects": "جلوه‌های صوتی",
  "Voice": "تایپ با صدا",
  "Keyboard": "صفحه‌کلید",
  "Diagnostics": "اطلاعات فنی",
  "Walkthrough": "تور راهنما",
  "Guide": "راهنما",
  "About": "درباره",

  /* about */
  "About cholo": "درباره‌ی cholo",
  "Close about": "بستن",
  "cholo is a canvas for your thoughts: cards you can write on, group and link, saved as files that belong entirely to you.":
    "cholo بوم افکار شماست: کارت‌هایی که می‌توانید روی آن‌ها بنویسید، گروه‌بندی کنید و به هم پیوند دهید، و در قالب فایل‌هایی ذخیره می‌شوند که کاملاً به خود شما تعلق دارند.",
  "What is a Markdown file?": "فایل مارک‌داون چیست؟",
  "Markdown (.md) is the simplest kind of text file. Any notes app, any code editor, even a phone can open it — no special program and no account needed. cholo saves each board as one: the title becomes the file's name, every card becomes a paragraph and every deck becomes a section. Positions, colours and links are kept in invisible comments, so the board comes back exactly as you left it. Any ordinary Markdown note can be opened as a board, too.":
    "مارک‌داون ساده‌ترین نوع فایل متنی است. هر برنامه‌ی یادداشت، هر ویرایشگر کد و حتی گوشی همراه می‌تواند آن را باز کند؛ بدون نیاز به نرم‌افزار خاص یا حساب کاربری. cholo هر تخته را در یک فایل مارک‌داون ذخیره می‌کند: عنوان تخته به نام فایل تبدیل می‌شود، هر کارت یک بند و هر دسته یک بخش. جای کارت‌ها، رنگ‌ها و پیوندها در توضیحاتی نامرئی نگه‌داری می‌شود تا تخته دقیقاً همان‌طور که رهایش کرده‌اید بازگردد. هر یادداشت مارک‌داون معمولی را هم می‌توان به‌عنوان تخته باز کرد.",
  "Your files, your rules": "فایل‌ها از آنِ شماست",
  "There is no cholo account and no cholo server that stores your boards. Your work lives on this device, and the files you save belong only to you. Keep them, move them, back them up, sync them with any service you like, or delete them. Nobody else holds a copy, and if cholo ever disappears, your notes stay readable.":
    "cholo حساب کاربری ندارد و هیچ سروری تخته‌های شما را ذخیره نمی‌کند. کارهای شما روی همین دستگاه می‌ماند و فایل‌هایی که ذخیره می‌کنید فقط به خود شما تعلق دارد. می‌توانید آن‌ها را نگه دارید، جابه‌جا کنید، پشتیبان بگیرید، با هر سرویسی که دوست دارید همگام‌سازی کنید یا حذف کنید. هیچ‌کس دیگری نسخه‌ای از آن‌ها ندارد و اگر روزی cholo از میان برود، یادداشت‌های شما همچنان خواندنی می‌مانند.",
  "Privacy comes first": "حریم خصوصی در اولویت است",
  "Notes are some of the most personal things you will ever write: half-formed ideas, plans, worries. They should not depend on a company's servers, a subscription, or someone else's decision to keep an app running. Files you own outlast any app, and what never leaves your device cannot be read, sold or lost by anyone else.":
    "یادداشت‌ها از شخصی‌ترین چیزهایی هستند که می‌نویسید: ایده‌های نیمه‌کاره، برنامه‌ها و نگرانی‌ها. این نوشته‌ها نباید به سرورهای یک شرکت، یک اشتراک ماهانه یا تصمیم دیگران برای ادامه‌ی کار یک برنامه وابسته باشند. فایلی که مالک آن هستید از هر برنامه‌ای بیشتر دوام می‌آورد، و آنچه هرگز دستگاه شما را ترک نکند را هیچ‌کس نمی‌تواند بخواند، بفروشد یا از دست بدهد.",
  "Inspired by Obsidian Canvas": "الهام‌گرفته از کانواسِ ابسیدین",
  "cholo is inspired by Obsidian Canvas — the infinite board where Obsidian turns notes into cards you can arrange and connect — and by Obsidian's philosophy of local-first, plain-text notes that belong to you. It is a practice project: a personal exercise in building something small, private and well made. It is independent and not affiliated with Obsidian.":
    "cholo از کانواسِ ابسیدین الهام گرفته است — همان بوم بی‌پایانی که ابسیدین در آن یادداشت‌ها را به کارت‌هایی قابل چیدن و پیوندپذیر تبدیل می‌کند — و از فلسفه‌ی ابسیدین: یادداشت‌های متنیِ ساده که ابتدا روی دستگاه خودتان ذخیره می‌شوند و متعلق به شما هستند. این پروژه یک تمرین است؛ تجربه‌ای شخصی برای ساختن چیزی کوچک، خصوصی و باکیفیت. cholo مستقل است و هیچ وابستگی‌ای به ابسیدین ندارد.",
  "Designed & developed by": "طراحی و توسعه",
  "Sohrab Asadi": "سهراب اسدی",
  "cholo never sends your boards anywhere. The only things that come from the internet are the hand-tracking model used by Airboard and, when you dictate, your browser's own speech recognition.":
    "cholo هرگز تخته‌های شما را به جایی ارسال نمی‌کند. تنها چیزهایی که از اینترنت دریافت می‌شوند، مدل ردیابی دست برای ایربورد و، هنگام دیکته کردن، سرویس تشخیص گفتار خودِ مرورگر شماست.",

  /* voice */
  "Allow the microphone…": "لطفاً دسترسی میکروفون را مجاز کنید…",
  "Listening · English": "در حال گوش دادن · انگلیسی",
  "Listening · فارسی": "در حال گوش دادن · فارسی",
  "Stop voice input": "توقف تایپ با صدا",
  "Voice input — tap to dictate, hold to switch language": "تایپ با صدا — برای دیکته لمس کنید، برای تغییر زبان نگه دارید",
  "Voice input · tap to dictate · hold to switch language (now {lang})": "تایپ با صدا · برای دیکته لمس کنید · برای تغییر زبان نگه دارید (اکنون: {lang})",
  "voice capture": "تایپ با صدا",
  "Switch language": "تغییر زبان",
  "Stop voice capture": "توقف تایپ با صدا",
  "Waiting for microphone permission…": "در انتظار مجوز میکروفون…",
  "Microphone blocked — allow it from the lock icon in the address bar, then try again.": "میکروفون مسدود است — از نماد قفل در نوار نشانی آن را مجاز کنید و دوباره تلاش کنید.",
  "No microphone was found.": "میکروفونی پیدا نشد.",
  "The microphone is being used by another app.": "میکروفون در حال استفاده‌ی برنامه‌ای دیگر است.",
  "Could not open the microphone.": "باز کردن میکروفون ممکن نشد.",
  "on-device · works offline": "روی دستگاه · بدون نیاز به اینترنت",
  "online": "آنلاین",
  "Speech recognition keeps stopping — check the microphone and your connection.": "تشخیص گفتار مدام متوقف می‌شود — میکروفون و اتصال اینترنت را بررسی کنید.",
  "Voice capture isn't supported in this browser — try Chrome, Edge or Safari.": "این مرورگر از تایپ با صدا پشتیبانی نمی‌کند — کروم، اج یا سافاری را امتحان کنید.",
  "گفتار فارسی · Farsi voice": "گفتار فارسی",
  "English voice": "گفتار انگلیسی",
  "کیبورد فارسی · Farsi keyboard": "صفحه‌کلید فارسی",
  "English keyboard": "صفحه‌کلید انگلیسی",

  /* text menu */
  "Highlight": "برجسته‌سازی",
  "Unmark": "حذف برجسته‌سازی",
  "Copy": "کپی",
  "Cut": "برش",
  "Paste": "چسباندن",

  /* camera-mode bars */
  "{n} cards selected": "{n} کارت انتخاب شده",
  "1 card selected": "۱ کارت انتخاب شده",
  "Stack": "روی هم چیدن",
  "Deselect": "لغو انتخاب",
  "Pinch a selected card to move all · buttons above act on all": "یکی از کارت‌های انتخاب‌شده را بگیرید تا همه جابه‌جا شوند · دکمه‌های بالا روی همه اثر می‌گذارند",
  "Previous card": "کارت قبلی",
  "Next card": "کارت بعدی",
  "Deselect group": "لغو انتخاب گروه",
  "{name} · {n} cards": "{name} · {n} کارت",
  "Fist the deck again: next card · first button below: take the top card out · pinch, release, spread: ungroup":
    "دوباره مشت روی دسته: کارت بعدی · دکمه‌ی اول پایین: خارج کردن کارت بالایی · گرفتن، رها کردن و باز کردن: جدا شدن گروه",

  /* walkthrough offer + walkthrough */
  "New here?": "برای اولین بار اینجا هستید؟",
  "Take a short, animated walkthrough of the controls.": "یک تور کوتاه و متحرک از امکانات برنامه ببینید.",
  "Start walkthrough": "شروع تور",
  "Skip": "رد کردن",
  "Close": "بستن",
  "Close walkthrough": "بستن تور",
  "Next": "بعدی",
  "Done": "پایان",
  "Hands": "دست‌ها",
  "Touch & mouse": "لمس و ماوس",
  "New card": "کارت جدید",
  "Double-tap (or double-click) empty canvas.": "روی بخش خالی صفحه دو بار ضربه بزنید (یا دو بار کلیک کنید).",
  "Select and type": "انتخاب و نوشتن",
  "Tap a card to select it. Tap its text to type.": "برای انتخاب، روی کارت ضربه بزنید. برای نوشتن، روی متن آن ضربه بزنید.",
  "Pick several": "انتخاب چند کارت",
  "Hold a card, then tap more cards to pick them.": "یک کارت را نگه دارید، سپس روی کارت‌های دیگر ضربه بزنید تا انتخاب شوند.",
  "Frame select": "انتخاب با کادر",
  "Hold empty canvas, then drag around the cards.": "بخش خالی را نگه دارید و دور کارت‌ها بکشید.",
  "Group the picked cards into one deck.": "کارت‌های انتخاب‌شده را در یک دسته گروه کنید.",
  "Link": "پیوند",
  "Link puts a card or a deck under another card.": "پیوند، یک کارت یا یک دسته را زیر کارتی دیگر قرار می‌دهد.",
  "Take the walkthrough": "مشاهده‌ی تور راهنما",
  "Round buttons, bottom right": "دکمه‌های گرد، پایین سمت راست",
  "Zoom · reset the view": "بزرگ‌نمایی · بازنشانی نما",
  "Tidy up · sound · language · about": "مرتب‌سازی · صدا · زبان · درباره",
  "Zoom and text size": "بزرگ‌نمایی و اندازه‌ی متن",
  "Pinch to zoom, or use the buttons at the bottom right. Pinch while typing to size the text.": "برای بزرگ‌نمایی با دو انگشت بگیرید یا از دکمه‌های پایین سمت راست استفاده کنید. هنگام نوشتن، همین کار اندازه‌ی متن را تغییر می‌دهد.",
  "Tap the mic to dictate. Hold it to switch language.": "برای دیکته، میکروفون را لمس کنید. برای تغییر زبان آن را نگه دارید.",
  "Menu and files": "منو و فایل‌ها",
  "Moon turns on dark mode, the arrow saves a .md file. The menu has the rest.": "ماه، حالت تاریک را روشن می‌کند و پیکان، تخته را به‌صورت فایل مارک‌داون ذخیره می‌کند. بقیه‌ی امکانات در منو است.",
  "Move": "جابه‌جایی",
  "Select": "انتخاب",
  "Several cards": "چند کارت",
  "Type": "نوشتن",
  "Board": "تخته",
  "Hold your index finger up on empty canvas.": "انگشت اشاره‌ی خود را روی بخش خالی صفحه بالا نگه دارید.",
  "Pinch a card to move it, or the canvas to pan.": "کارت را با دو انگشت بگیرید تا جابه‌جا شود، یا صفحه را بگیرید تا حرکت کند.",
  "Make a fist over a card. Again: its buttons.": "روی کارت مشت کنید. بار دوم: دکمه‌های آن نمایان می‌شود.",
  "With your second hand, pinch cards or drag a frame.": "با دست دوم، کارت‌ها را بگیرید یا کادری بکشید.",
  "Rock sign opens the keyboard. Phone sign, voice.": "نشانه‌ی راک صفحه‌کلید را باز می‌کند و نشانه‌ی تلفن، تایپ با صدا را.",
  "Palms together: tidy up. Both fists: dark mode.": "کف دست‌ها به هم: مرتب‌سازی. هر دو مشت: حالت تاریک.",
  "hold your index finger up": "انگشت اشاره‌ی خود را بالا نگه دارید",
  "pinch to move · pinch the canvas to pan": "برای جابه‌جایی بگیرید · صفحه را بگیرید تا حرکت کند",
  "fist to select · again for its buttons": "برای انتخاب مشت کنید · دوباره برای دکمه‌ها",
  "second hand: pinch the canvas and drag": "دست دوم: صفحه را بگیرید و بکشید",
  "rock sign": "نشانه‌ی راک",
  "phone sign": "نشانه‌ی تلفن",
  "palms together: tidy up": "کف دست‌ها به هم: مرتب‌سازی",
  "both fists: dark mode": "هر دو مشت: حالت تاریک",
  "Aa": "آ",
  "{a} / {b}": "{a} از {b}",
  "board.md": "تخته.md",

  /* guide */
  "Typing": "نوشتن",
  "Esc · deselect": "اسکیپ · لغو انتخاب",
  "Main hand": "دست اصلی",
  "right": "راست",
  "left": "چپ",
  "Reset board": "بازنشانی تخته",
  "Close guide": "بستن راهنما",
  "Cards": "کارت‌ها",
  "Groups": "گروه‌ها",
  "Decks": "دسته‌ها",
  "View": "نما",
  "Hand keys": "کلیدهای دستی",
  "Index finger, held on canvas": "انگشت اشاره، ثابت روی صفحه",
  "Pinch a card": "گرفتن کارت با دو انگشت",
  "Move it": "جابه‌جا می‌شود",
  "Pinch the canvas": "گرفتن صفحه با دو انگشت",
  "Pan": "صفحه حرکت می‌کند",
  "Fist on a card": "مشت روی کارت",
  "Select · again for buttons": "انتخاب · بار دوم برای دکمه‌ها",
  "Pinch a button": "گرفتن یک دکمه",
  "Press it (bin asks first)": "فشرده می‌شود (سطل زباله ابتدا می‌پرسد)",
  "Pinch, push or pull": "گرفتن و هل دادن یا کشیدن",
  "Back · front layer": "لایه‌ی پشت · جلو",
  "2nd hand: pinch a card": "دست دوم: گرفتن کارت",
  "Add to selection": "به انتخاب اضافه می‌شود",
  "2nd hand: pinch canvas, drag": "دست دوم: گرفتن صفحه و کشیدن",
  "Frame-select": "انتخاب با کادر",
  "Hover one, fist another · 2 s": "نگه داشتن یک کارت و مشت کردن روی کارت دیگر · ۲ ثانیه",
  "Put it below": "زیر آن قرار می‌گیرد",
  "Drop a card on another": "رها کردن کارت روی کارت دیگر",
  "Stack them": "روی هم چیده می‌شوند",
  "Fist on a deck": "مشت روی دسته",
  "Select · again for next card": "انتخاب · بار دوم برای کارت بعدی",
  "Pinch deck, release, spread": "گرفتن دسته، رها کردن، باز کردن",
  "Victory sign, up / down": "نشانه‌ی پیروزی، بالا / پایین",
  "Zoom · text size": "بزرگ‌نمایی · اندازه‌ی متن",
  "Palms together · 2 s": "کف دست‌ها به هم · ۲ ثانیه",
  "…keep to 7 s": "…تا ۷ ثانیه ادامه دهید",
  "Put all away": "همه جمع می‌شوند",
  "Both fists": "هر دو مشت",
  "Rock sign, hold": "نشانه‌ی راک، نگه داشتن",
  "Keyboard on / off": "صفحه‌کلید روشن / خاموش",
  "Phone sign, hold": "نشانه‌ی تلفن، نگه داشتن",
  "Voice on / off": "تایپ با صدا روشن / خاموش",
  "Pinch a key": "گرفتن یک کلید",
  "Type it": "تایپ می‌شود",
  "Point at text": "اشاره به متن",
  "Move the cursor": "نشانگر جابه‌جا می‌شود",
  "Pinch text, drag": "گرفتن متن و کشیدن",
  "Select · copy · paste": "انتخاب · کپی · چسباندن",
  "Fist · main / 2nd hand": "مشت · دست اصلی / دوم",
  "Space / Backspace": "فاصله / پاک‌کردن",
  "Pinky · main / 2nd hand": "انگشت کوچک · دست اصلی / دوم",
  "Dot / Enter": "نقطه / اینتر",
  "EN ⇄ فارسی": "انگلیسی ⇄ فارسی",
  "Tap a card": "ضربه روی کارت",
  "Select · buttons appear": "انتخاب · نمایش دکمه‌ها",
  "Tap its text": "ضربه روی متن کارت",
  "Pinch while typing": "گرفتن با دو انگشت هنگام نوشتن",
  "Text size · trackpad too": "اندازه‌ی متن · با تاچ‌پد هم ممکن است",
  "Drag a card · the canvas": "کشیدن کارت یا صفحه",
  "Move · pan": "جابه‌جایی",
  "Double-tap the canvas": "دو بار ضربه روی صفحه",
  "Link button, on top": "دکمه‌ی پیوند، بالای کارت",
  "Then tap the card it goes under": "سپس روی کارتی که باید زیر آن برود ضربه بزنید",
  "Tap a deck": "ضربه روی یک دسته",
  "Hold the selected deck · Enter": "نگه داشتن دسته‌ی انتخاب‌شده · اینتر",
  "Type into its top card": "نوشتن در کارت بالایی",
  "Title · link, above the deck": "عنوان · پیوند، بالای دسته",
  "Tap the title to rename · link the deck": "برای تغییر نام روی عنوان ضربه بزنید · دسته را پیوند دهید",
  "Buttons under the deck": "دکمه‌های زیر دسته",
  "Take out · ungroup · layers": "خارج کردن · جدا کردن گروه · لایه‌ها",
  "Hold a card or deck": "نگه داشتن کارت یا دسته",
  "Pick it · tap more to add": "انتخاب می‌شود · برای افزودن بقیه ضربه بزنید",
  "Hold the canvas, then drag": "نگه داشتن صفحه، سپس کشیدن",
  "Bar at the bottom": "نوار پایین",
  "Bin · colour · layer · group · link": "سطل · رنگ · لایه · گروه · پیوند",
  "Microphone · tap": "میکروفون · یک ضربه",
  "Dictate · tap again to stop": "دیکته کنید · برای توقف دوباره ضربه بزنید",
  "Microphone · hold": "میکروفون · نگه داشتن",
  "Two fingers · mouse wheel": "دو انگشت · چرخ ماوس",
  "Zoom · pan": "بزرگ‌نمایی · جابه‌جایی",
  "Title box, top": "کادر عنوان، بالا",
  "Name the board": "نام تخته را بنویسید",
  "cholo, top left": "cholo، بالا سمت چپ",
  "Back to the main menu": "بازگشت به منوی اصلی",
  "Moon · download, top right": "ماه · دانلود، بالا سمت راست",
  "Dark mode · save the board as .md": "حالت تاریک · ذخیره‌ی تخته به‌صورت فایل مارک‌داون",
  "Menu, top right": "منو، بالا سمت راست",
  "Zoom · tidy up · sound · more": "بزرگ‌نمایی · مرتب‌سازی · صدا · بیشتر",
  "Load boards · Open a .md file": "تخته‌های من · باز کردن فایل مارک‌داون",
  "Bring a saved board back": "بازگرداندن تخته‌ی ذخیره‌شده",

  /* toasts */
  "Card limit reached": "به سقف تعداد کارت‌ها رسیدید",
  "Stacked · {n} cards": "روی هم چیده شد · {n} کارت",
  "Group selected · tap: next card · hold or Enter: type": "گروه انتخاب شد · ضربه: کارت بعدی · نگه داشتن یا اینتر: نوشتن",
  "Group selected · fist again = next card · the first button under it takes the top card out · pinch + spread to ungroup":
    "گروه انتخاب شد · مشت دوباره = کارت بعدی · دکمه‌ی اول زیر آن، کارت بالایی را خارج می‌کند · گرفتن و باز کردن = جدا شدن گروه",
  "Taken out of the group": "از گروه خارج شد",
  "Taken out · the group is gone (one card left)": "خارج شد · گروه از بین رفت (یک کارت باقی مانده است)",
  "Ungrouped · {n} cards": "گروه جدا شد · {n} کارت",
  "Select at least two cards to stack them": "برای روی هم چیدن، دست‌کم دو کارت انتخاب کنید",
  "Cards tidied up": "کارت‌ها مرتب شدند",
  "Highlight removed": "برجسته‌سازی حذف شد",
  "Highlighted": "برجسته شد",
  "Nothing to paste": "چیزی برای چسباندن وجود ندارد",
  "Pasted": "چسبانده شد",
  "Copied": "کپی شد",
  "Text cut": "برش داده شد",
  "Select a card first, then press the microphone": "ابتدا یک کارت انتخاب کنید، سپس میکروفون را لمس کنید",
  "Select a card first (fist over it), then show the phone sign to dictate": "ابتدا یک کارت انتخاب کنید (روی آن مشت کنید)، سپس برای دیکته نشانه‌ی تلفن را نشان دهید",
  "Voice capture isn't supported in this browser — try Chrome, Edge or Safari": "این مرورگر از تایپ با صدا پشتیبانی نمی‌کند — کروم، اج یا سافاری را امتحان کنید",
  "Voice capture stopped": "تایپ با صدا متوقف شد",
  "Select a card first (fist over it), then open the keyboard": "ابتدا یک کارت انتخاب کنید (روی آن مشت کنید)، سپس صفحه‌کلید را باز کنید",
  "Keyboard on · pinch a key to type it": "صفحه‌کلید روشن شد · برای تایپ، یک کلید را بگیرید",
  "Dark mode on": "حالت تاریک روشن شد",
  "Dark mode off": "حالت تاریک خاموش شد",
  "Link · pick the card it goes under": "پیوند · کارتی را که زیر آن می‌رود انتخاب کنید",
  "Pick another card": "کارت دیگری انتخاب کنید",
  "Linked · {n} placed under": "پیوند شد · {n} کارت زیر آن قرار گرفت",
  "Linked · placed under": "پیوند شد · زیر آن قرار گرفت",
  "Sent to the background": "به پس‌زمینه رفت",
  "Brought to the foreground": "به پیش‌زمینه آمد",
  "Deleted {n} cards": "{n} کارت حذف شد",
  "Card deleted": "کارت حذف شد",
  "{n} cards put away · click the pile to bring them back": "{n} کارت جمع شد · برای بازگرداندن، روی دسته‌ی آن‌ها کلیک کنید",
  "{n} card put away · click the pile to bring them back": "{n} کارت جمع شد · برای بازگرداندن، روی دسته‌ی آن کلیک کنید",
  "Cards are back": "کارت‌ها بازگشتند",
  "Placed in the background": "در پس‌زمینه قرار گرفت",
  "Placed in the foreground": "در پیش‌زمینه قرار گرفت",
  "{n} cards selected · drag one to move them all": "{n} کارت انتخاب شد · یکی را بکشید تا همه جابه‌جا شوند",
  "{n} card selected · drag one to move them all": "{n} کارت انتخاب شد · آن را بکشید تا جابه‌جا شود",
  "Nothing in the frame": "چیزی درون کادر نیست",
  "Placed below": "زیر آن قرار گرفت",
  "Main hand: right": "دست اصلی: راست",
  "Main hand: left": "دست اصلی: چپ",
  "The .md file could not be updated — save it again": "فایل مارک‌داون به‌روز نشد — دوباره ذخیره‌اش کنید",
  "Saved · {name} · it updates as you work": "ذخیره شد · {name} · با ادامه‌ی کار شما به‌روز می‌شود",
  "Saved to your downloads · {name}": "در بخش دانلودها ذخیره شد · {name}",
  "Saved · {name}": "ذخیره شد · {name}",
  "Opened · {name} · each paragraph is a card": "باز شد · {name} · هر بند یک کارت است",
  "Opened · {name}": "باز شد · {name}",
};

/** the templates of the dictionary ("Stacked · {n} cards"), turned into patterns that finished English sentences can be matched with */
const TEMPLATES: { re: RegExp; names: string[]; out: string }[] = Object.keys(FA)
  .filter((k) => k.includes("{"))
  .map((k) => {
    const names: string[] = [];
    const src = k
      .split(/(\{\w+\})/)
      .map((part) => {
        const m = /^\{(\w+)\}$/.exec(part);
        if (!m) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.push(m[1]);
        return m[1] === "n" || m[1] === "pct" ? "(\\d+)" : "(.+?)";
      })
      .join("");
    return { re: new RegExp(`^${src}$`), names, out: FA[k] };
  });

/**
 * A text in the current language. `key` is the English text; `vars` fills its {placeholders}.
 * Texts that have no Farsi entry stay as they are.
 */
export function t(key: string, vars?: Vars): string {
  if (lang !== "fa") return fill(key, vars, false);
  const hit = FA[key];
  if (hit !== undefined) return fill(hit, vars, true);
  if (!vars) {
    // a finished English sentence that was made from a template
    for (const tp of TEMPLATES) {
      const m = tp.re.exec(key);
      if (!m) continue;
      const v: Vars = {};
      tp.names.forEach((nm, i) => (v[nm] = m[i + 1]));
      return fill(tp.out, v, true);
    }
  }
  return fill(key, vars, true);
}
