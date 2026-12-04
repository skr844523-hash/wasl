import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { EXTRA } from './strings'
const DICT = {
  ar: {
    brand: 'وصل',
    tagline: 'رسائل فورية، بلا تعقيد',
    signInTitle: 'أهلًا بك في وصل',
    signInSub: 'سجّل الدخول لتبدأ محادثاتك وتجدها على كل أجهزتك',
    signInCta: 'تسجيل الدخول أو إنشاء حساب',
    signInNote: 'سجّل الدخول بالبريد الإلكتروني وكلمة المرور.', installAndroid: 'حمّل تطبيق أندرويد',
    signInFeat1: 'محادثات ومجموعات وقنوات في مكان واحد',
    signInFeat2: 'تحديث فوري على كل الأجهزة',
    signInFeat3: 'تحكّم كامل في من يراك وكيف',
    chats: 'المحادثات', contacts: 'جهات الاتصال', stories: 'الحالات', discover: 'استكشاف', settings: 'الإعدادات', admin: 'الإدارة',
    search: 'بحث', searchChats: 'ابحث في المحادثات', searchUsers: 'ابحث باسم المستخدم أو الاسم',
    searchAll: 'ابحث في وصل', searchHint: 'اسم، اسم مستخدم، أو رسالة',
    noChats: 'لا توجد محادثات بعد', noChatsSub: 'اضغط الزر أدناه لبدء محادثة أو مجموعة',
    newChat: 'محادثة جديدة', newGroup: 'مجموعة جديدة', newChannel: 'قناة جديدة',
    archived: 'المؤرشفة', pinned: 'مثبّتة', muted: 'مكتومة',
    mute: 'كتم', unmute: 'إلغاء الكتم', archive: 'أرشفة', unarchive: 'إظهار', pin: 'تثبيت', unpin: 'إلغاء التثبيت',
    today: 'اليوم', yesterday: 'أمس',
    online: 'متصل الآن', offline: 'غير متصل', lastSeen: 'آخر ظهور', typing: 'يكتب…', recordingNow: 'يسجل صوتًا…',
    typeMessage: 'اكتب رسالة…', send: 'إرسال', attach: 'إرفاق', photo: 'صورة', camera: 'كاميرا', document: 'مستند', video: 'فيديو',
    location: 'الموقع', voiceNote: 'رسالة صوتية', startRecord: 'تسجيل صوتي',
    recording: 'جارٍ التسجيل…', stop: 'إيقاف وإرسال', cancel: 'إلغاء',
    reply: 'رد', edit: 'تعديل', delete: 'حذف', copy: 'نسخ', react: 'تفاعل', report: 'إبلاغ', block: 'حظر', unblock: 'إلغاء الحظر',
    deleteForEveryone: 'حذف للجميع', deleteConfirm: 'سيتم حذف الرسالة نهائيًا لدى الجميع.', deleteForMe: 'حذف لدي', saveSticker: 'حفظ الملصق', stickerSaved: 'محفوظ في ملصقاتي ✓', blockedByNotice: 'لا يمكنك مراسلة هذا الشخص',
    messageDeleted: 'تم حذف هذه الرسالة', edited: 'تم التعديل', seen: 'تمت القراءة', delivered: 'تم التسليم',
    sending: 'جارٍ الإرسال…', retry: 'إعادة المحاولة', noMessages: 'لا رسائل بعد — ابدأ الحديث',
    chatInfo: 'معلومات المحادثة', groupInfo: 'معلومات المجموعة', members: 'الأعضاء', addMembers: 'إضافة أعضاء',
    leaveGroup: 'مغادرة المجموعة', makeAdmin: 'ترقية إلى مشرف', groupAdmin: 'مشرف', groupOwner: 'المالك',
    subscribe: 'اشتراك', subscribed: 'مشترك', subscribers: 'مشترك', posts: 'المنشورات', newPost: 'منشور جديد',
    publish: 'نشر', discoverChannels: 'القنوات العامة', createChannel: 'إنشاء قناة', channelName: 'اسم القناة',
    channelHandle: 'المعرّف (بدون @)', channelDesc: 'الوصف', publicCh: 'عامة', privateCh: 'خاصة',
    noChannels: 'لا توجد قنوات بعد', openChannel: 'فتح القناة', channel: 'قناة', channels: 'قنوات',
    myStatus: 'حالتي', addStatus: 'إضافة حالة', textStory: 'نص', photoStory: 'صورة', storyText: 'اكتب نص الحالة…',
    viewers: 'المشاهدون', noViewers: 'لا مشاهدات بعد', story24: 'تختفي تلقائيًا بعد ٢٤ ساعة', noStories: 'لا توجد حالات الآن',
    myStories: 'حالاتي', storyNote: 'تظهر حالتك لكل مستخدمي وصل حتى تنتهي مدة الـ٢٤ ساعة.',
    deleteStory: 'حذف الحالة',
    profile: 'الملف الشخصي', displayName: 'الاسم الظاهر', username: 'اسم المستخدم', bio: 'نبذة', profileCover: 'صورة الغلاف',
    save: 'حفظ', saved: 'تم الحفظ', uploadPhoto: 'تغيير الصورة', setupTitle: 'أنشئ ملفك الشخصي',
    setupSub: 'اسم مستخدم فريد يُتيح للآخرين إيجادك على وصل', start: 'ابدأ',
    privacy: 'الخصوصية', showLastSeen: 'إظهار آخر ظهور', showOnline: 'إظهار حالة الاتصال', showPhoto: 'إظهار صورة الملف',
    appearance: 'المظهر', themeDark: 'داكن', themeLight: 'فاتح', language: 'اللغة', arabic: 'العربية', english: 'English',
    account: 'الحساب', signOut: 'تسجيل الخروج', manageAccount: 'إدارة الحساب (خروج / حذف)',
    blockedUsers: 'المحظورون', noBlocked: 'لا يوجد مستخدمون محظورون',
    dataStorage: 'البيانات والتخزين', storageUsed: 'المساحة المستخدمة',
    about: 'حول التطبيق', terms: 'شروط الاستخدام', privacyPolicy: 'سياسة الخصوصية', version: 'الإصدار',
    aboutText: 'وصل منصة مراسلة عربية: محادثات فردية وجماعية وقنوات وحالات، بتجربة سريعة تعمل على كل الأجهزة.',
    adminPanel: 'لوحة الإدارة', usersCount: 'المستخدمون', messagesCount: 'الرسائل', chatsCount: 'المحادثات',
    reports: 'البلاغات', users: 'المستخدمون', suspend: 'إيقاف', unsuspend: 'إلغاء الإيقاف', ban: 'حظر',
    dismiss: 'تجاهل', resolve: 'معالجة', reason: 'السبب', noReports: 'لا توجد بلاغات', registrations: 'التسجيلات الشهرية',
    contactAdded: 'تمت الإضافة', addContact: 'إضافة جهة اتصال', removeContact: 'إزالة من جهات الاتصال',
    myQR: 'رمز QR الخاص بي', share: 'مشاركة', copied: 'تم النسخ',
    error: 'حدث خطأ', tryAgain: 'حاول مرة أخرى', tooLarge: 'الملف أكبر من ٢٥ ميغابايت', badVideo: 'الملف ده مش فيديو سليم',
    loading: 'جارٍ التحميل…', you: 'أنت', pickMembers: 'اختر الأعضاء', create: 'إنشاء',
    callsNotice: 'المكالمات الصوتية والمرئية غير متاحة في تطبيقات الويب — اطلب مكالمة داخل المحادثة وسنبلغك.',
    callRequest: 'طلب مكالمة', callRequests: 'طلبات المكالمات', noResults: 'لا نتائج',
    blockedNotice: 'لن تتمكن من مراسلة هذا المستخدم.', reportSent: 'تم إرسال البلاغ',
    searchInChat: 'ابحث في المحادثة', close: 'إغلاق', done: 'تم',
    noContacts: 'لا توجد جهات اتصال بعد', recent: 'الأخيرة', suggested: 'مقترحون',
    profileLinkCopied: 'تم نسخ رابط الملف', contactRequired: 'أضف جهة الاتصال أولًا',
    noPosts: 'لا توجد منشورات بعد', groupName: 'اسم المجموعة', groupDesc: 'وصف المجموعة',

    /* filters + discovery */
    filterAll: 'الكل', filterUnread: 'غير مقروءة', filterGroups: 'مجموعات', filterChannels: 'قنوات',
    noUnread: 'لا رسائل غير مقروءة', people: 'أشخاص', findPeople: 'العثور على أشخاص',
    findTitle: 'ابحث عن شخص', findSub: 'بالاسم أو باسم المستخدم — أو شارك رمزك ليجدوك',
    addToContacts: 'إضافة', startChatting: 'مراسلة',
    searchByHandle: 'اسم المستخدم', scanHint: 'امسح الرمز بكاميرا هاتفك لفتح الملف',
    discoverSub: 'قنوات عامة وأشخاص على وصل',

    /* message actions */
    forward: 'تحويل', forwardTo: 'تحويل إلى', forwarded: 'محوَّلة',
    star: 'حفظ في المحفوظة', unstar: 'إزالة من المحفوظة',
    starred: 'الرسائل المحفوظة', noStarred: 'لا رسائل محفوظة بعد',
    pinMessage: 'تثبيت', pinnedMessage: 'رسالة مثبتة', pinnedInChat: 'مثبتة',
    translate: 'ترجمة', translating: 'جارٍ الترجمة…', translation: 'الترجمة', hideTranslation: 'إخفاء الترجمة',
    selectChat: 'اختر محادثة', messageInfo: 'المعلومة',

    /* privacy + preferences */
    privacySecurity: 'الخصوصية والأمان', preferences: 'التفضيلات', content: 'المحتوى',
    discoverable: 'السماح بالعثور عليّ', discoverableSub: 'يظهر اسمك في نتائج البحث',
    showBio: 'إظهار النبذة', receipts: 'إيصالات القراءة', receiptsSub: 'إيقافها يخفي علامات القراءة عن الطرف الآخر',
    allowInvites: 'من يمكنه إضافتي لمجموعة', allowMessages: 'من يمكنه مراسلتي',
    everyone: 'الجميع', contactsOnly: 'جهات الاتصال فقط', nobody: 'لا أحد',
    wallpaper: 'خلفية المحادثة', wallAurora: 'شفق', wallNoir: 'ليل', wallDunes: 'كثبان', wallMint: 'نعناع', wallPlain: 'سادة',
    sessionsNote: 'تظهر جلستان؟ يمكنك الخروج من كل الأجهزة عبر إدارة الحساب.',
    qrShare: 'شاركني على وصل', copyLink: 'نسخ الرابط',
    hiddenByPrivacy: 'أخفاه صاحبه',
    msgBlocked: 'هذا الشخص لا يستقبل رسائل جديدة',
    contactsOnlyError: 'هذا الشخص يستقبل الرسائل من جهات اتصاله فقط — أضفه أولًا',
    inviteBlocked: 'بعض الأشخاص لا يسمحون بالإضافة إلى المجموعات، تم تخطيهم',
  },
  en: {
    brand: 'WASL',
    tagline: 'Instant messaging, minus the noise',
    signInTitle: 'Welcome to WASL',
    signInSub: 'Sign in to start chatting — your conversations follow you everywhere',
    signInCta: 'Sign in or create an account',
    signInNote: 'Sign in with your email and password.', installAndroid: 'Get the Android app',
    signInFeat1: 'Chats, groups and channels in one place',
    signInFeat2: 'Instant on every device',
    signInFeat3: 'Full control over who sees you',
    chats: 'Chats', contacts: 'Contacts', stories: 'Stories', discover: 'Discover', settings: 'Settings', admin: 'Admin',
    search: 'Search', searchChats: 'Search conversations', searchUsers: 'Search by username or name',
    searchAll: 'Search WASL', searchHint: 'Name, username or message',
    noChats: 'No conversations yet', noChatsSub: 'Tap the button below to start a chat or a group',
    newChat: 'New chat', newGroup: 'New group', newChannel: 'New channel',
    archived: 'Archived', pinned: 'Pinned', muted: 'Muted',
    mute: 'Mute', unmute: 'Unmute', archive: 'Archive', unarchive: 'Unarchive', pin: 'Pin', unpin: 'Unpin',
    today: 'Today', yesterday: 'Yesterday',
    online: 'Online', offline: 'Offline', lastSeen: 'Last seen', typing: 'typing…', recordingNow: 'recording audio…',
    typeMessage: 'Message…', send: 'Send', attach: 'Attach', photo: 'Photo', camera: 'Camera', document: 'Document', video: 'Video',
    location: 'Location', voiceNote: 'Voice message', startRecord: 'Record voice',
    recording: 'Recording…', stop: 'Stop & send', cancel: 'Cancel',
    reply: 'Reply', edit: 'Edit', delete: 'Delete', copy: 'Copy', react: 'React', report: 'Report', block: 'Block', unblock: 'Unblock',
    deleteForEveryone: 'Delete for everyone', deleteConfirm: 'This message will be removed for everyone.', deleteForMe: 'Delete for me', saveSticker: 'Save sticker', stickerSaved: 'Saved in my stickers ✓', blockedByNotice: 'You cannot message this person',
    messageDeleted: 'This message was deleted', edited: 'edited', seen: 'Read', delivered: 'Delivered',
    sending: 'Sending…', retry: 'Retry', noMessages: 'No messages yet — say hello',
    chatInfo: 'Chat info', groupInfo: 'Group info', members: 'Members', addMembers: 'Add members',
    leaveGroup: 'Leave group', makeAdmin: 'Make admin', groupAdmin: 'admin', groupOwner: 'owner',
    subscribe: 'Subscribe', subscribed: 'Subscribed', subscribers: 'subscribers', posts: 'Posts', newPost: 'New post',
    publish: 'Publish', discoverChannels: 'Public channels', createChannel: 'Create channel', channelName: 'Channel name',
    channelHandle: 'Handle (no @)', channelDesc: 'Description', publicCh: 'Public', privateCh: 'Private',
    noChannels: 'No channels yet', openChannel: 'Open channel', channel: 'Channel', channels: 'Channels',
    myStatus: 'My status', addStatus: 'Add status', textStory: 'Text', photoStory: 'Photo', storyText: 'Write your status…',
    viewers: 'Viewers', noViewers: 'No views yet', story24: 'Disappears after 24 hours', noStories: 'No stories right now',
    myStories: 'My stories', storyNote: 'Your story is visible to WASL users until the 24 hours end.',
    deleteStory: 'Delete story',
    profile: 'Profile', displayName: 'Display name', username: 'Username', bio: 'About', profileCover: 'Cover photo',
    save: 'Save', saved: 'Saved', uploadPhoto: 'Change photo', setupTitle: 'Create your profile',
    setupSub: 'A unique username lets people find you on WASL', start: 'Start',
    privacy: 'Privacy', showLastSeen: 'Show last seen', showOnline: 'Show online status', showPhoto: 'Show profile photo',
    appearance: 'Appearance', themeDark: 'Dark', themeLight: 'Light', language: 'Language', arabic: 'العربية', english: 'English',
    account: 'Account', signOut: 'Sign out', manageAccount: 'Manage account (sign out / delete)',
    blockedUsers: 'Blocked users', noBlocked: 'No blocked users',
    dataStorage: 'Data & storage', storageUsed: 'Storage used',
    about: 'About', terms: 'Terms of service', privacyPolicy: 'Privacy policy', version: 'Version',
    aboutText: 'WASL is an Arabic-first messaging platform: direct chats, groups, channels and stories — fast on every device.',
    adminPanel: 'Admin panel', usersCount: 'Users', messagesCount: 'Messages', chatsCount: 'Conversations',
    reports: 'Reports', users: 'Users', suspend: 'Suspend', unsuspend: 'Unsuspend', ban: 'Ban',
    dismiss: 'Dismiss', resolve: 'Resolve', reason: 'Reason', noReports: 'No reports', registrations: 'Registrations by month',
    contactAdded: 'Added', addContact: 'Add contact', removeContact: 'Remove contact',
    myQR: 'My QR code', share: 'Share', copied: 'Copied',
    error: 'Something went wrong', tryAgain: 'Try again', tooLarge: 'File is larger than 25 MB', badVideo: 'That file is not a playable video',
    loading: 'Loading…', you: 'You', pickMembers: 'Pick members', create: 'Create',
    callsNotice: 'Voice and video calls are not available in web apps — send a call request inside a chat instead.',
    callRequest: 'Request a call', callRequests: 'Call requests', noResults: 'No results',
    blockedNotice: 'You cannot message this user.', reportSent: 'Report sent',
    searchInChat: 'Search in chat', close: 'Close', done: 'Done',
    noContacts: 'No contacts yet', recent: 'Recent', suggested: 'Suggested',
    profileLinkCopied: 'Profile link copied', contactRequired: 'Add as a contact first',
    noPosts: 'No posts yet', groupName: 'Group name', groupDesc: 'Group description',

    /* filters + discovery */
    filterAll: 'All', filterUnread: 'Unread', filterGroups: 'Groups', filterChannels: 'Channels',
    noUnread: 'Nothing unread', people: 'People', findPeople: 'Find people',
    findTitle: 'Find someone', findSub: 'Search by name or username — or share your code',
    addToContacts: 'Add', startChatting: 'Message',
    searchByHandle: 'Username', scanHint: 'Scan the code with a phone camera to open the profile',
    discoverSub: 'Public channels and people on WASL',

    /* message actions */
    forward: 'Forward', forwardTo: 'Forward to', forwarded: 'Forwarded',
    star: 'Save message', unstar: 'Remove from saved',
    starred: 'Saved messages', noStarred: 'No saved messages yet',
    pinMessage: 'Pin', pinnedMessage: 'Pinned message', pinnedInChat: 'Pinned',
    translate: 'Translate', translating: 'Translating…', translation: 'Translation', hideTranslation: 'Hide translation',
    selectChat: 'Pick a conversation', messageInfo: 'Info',

    /* privacy + preferences */
    privacySecurity: 'Privacy & security', preferences: 'Preferences', content: 'Content',
    discoverable: 'Let people find me', discoverableSub: 'Your name appears in search results',
    showBio: 'Show my bio', receipts: 'Read receipts', receiptsSub: 'Turning this off hides read marks from others',
    allowInvites: 'Who can add me to groups', allowMessages: 'Who can message me',
    everyone: 'Everyone', contactsOnly: 'Contacts only', nobody: 'Nobody',
    wallpaper: 'Chat wallpaper', wallAurora: 'Aurora', wallNoir: 'Noir', wallDunes: 'Dunes', wallMint: 'Mint', wallPlain: 'Plain',
    sessionsNote: 'Two sessions shown? Sign out of all devices from Manage account.',
    qrShare: 'Share me on WASL', copyLink: 'Copy link',
    hiddenByPrivacy: 'Hidden by this person',
    msgBlocked: 'This person is not accepting new messages',
    contactsOnlyError: 'This person only accepts messages from contacts — add them first',
    inviteBlocked: 'Some people do not allow being added to groups — skipped',
  },
}

const I18nCtx = createContext(null)
const ThemeCtx = createContext(null)

function preferredLang() {
  try {
    const saved = localStorage.getItem('wasl_lang')
    if (saved === 'ar' || saved === 'en') return saved
  } catch (e) { /* ignore */ }
  return 'ar'
}

function preferredTheme() {
  try {
    const saved = localStorage.getItem('wasl_theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch (e) { /* ignore */ }
  return 'dark'
}

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(preferredLang)

  useEffect(() => {
    try { localStorage.setItem('wasl_lang', lang) } catch (e) { /* ignore */ }
    const root = document.documentElement
    root.lang = lang
    root.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])

  const value = useMemo(() => {
    const t = (key, vars) => {
      let s =
        (DICT[lang] && DICT[lang][key]) ??
        (EXTRA[lang] && EXTRA[lang][key]) ??
        DICT.en[key] ??
        EXTRA.en[key] ??
        key
      if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k])
      return s
    }
    return { lang, setLang, t, dir: lang === 'ar' ? 'rtl' : 'ltr' }
  }, [lang])

  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(preferredTheme)

  useEffect(() => {
    try { localStorage.setItem('wasl_theme', theme) } catch (e) { /* ignore */ }
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  return <ThemeCtx.Provider value={{ theme, setTheme }}>{children}</ThemeCtx.Provider>
}

export const useI18n = () => useContext(I18nCtx)

/* Arabic number+noun agreement: 0 / 1 / 2 / 3-10 / 11+ forms, English falls back to n + plural.
   Use for any count rendered next to a noun (members, viewers, subscribers, votes, mutual). */
const NOUNS = {
  viewers: { ar: { zero: 'لا مشاهدات', one: 'مشاهد واحد', two: 'مشاهدين', few: 'مشاهدين', many: 'مشاهدًا' }, en: ['viewer', 'viewers'] },
  members: { ar: { zero: 'لا أعضاء', one: 'عضو واحد', two: 'عضوين', few: 'أعضاء', many: 'عضوًا' }, en: ['member', 'members'] },
  subscribers: { ar: { zero: 'لا مشتركين', one: 'مشترك واحد', two: 'مشتركين', few: 'مشتركين', many: 'مشتركًا' }, en: ['subscriber', 'subscribers'] },
  votes: { ar: { zero: 'لا أصوات', one: 'صوت واحد', two: 'صوتين', few: 'أصوات', many: 'صوتًا' }, en: ['vote', 'votes'] },
  mutual: { ar: { zero: 'لا متابَعين مشتركين', one: 'متابَع مشترك واحد', two: 'متابَعين مشتركين', few: 'متابَعين مشتركين', many: 'متابَعًا مشتركًا' }, en: ['mutual follow', 'mutual follows'] },
}
export function countNoun(lang, key, n) {
  const d = NOUNS[key]
  if (!d) return String(n)
  if (lang === 'ar') {
    if (n === 0) return d.ar.zero
    if (n === 1) return d.ar.one
    if (n === 2) return d.ar.two
    if (n <= 10) return `${n} ${d.ar.few}`
    return `${n} ${d.ar.many}`
  }
  return `${n} ${n === 1 ? d.en[0] : d.en[1]}`
}
export const useTheme = () => useContext(ThemeCtx)
