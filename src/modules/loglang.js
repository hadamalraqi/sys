'use strict';
/* ═════════════ لغة اللوق (loglang.js) ═════════════
 * تحوّل بطاقة اللوق كاملة للغة السيرفر (ar / en) قبل الإرسال.
 * نص العضو (الرسائل المقتبسة • الأسماء • الأسباب المكتوبة) ما يتغير.
 */

/* [إنجليزي, عربي] — العناوين */
const TITLES = [
  ['New Member Joined', 'دخل عضو جديد'], ['Member Left', 'غادر عضو'], ['Bot Added', 'تمت إضافة بوت'], ['Bot Removed', 'تمت إزالة بوت'],
  ['Invite Created', 'تم إنشاء دعوة'], ['Invite Deleted', 'تم حذف دعوة'], ['Role Added', 'تمت إضافة رتبة'], ['Role Removed', 'تم سحب رتبة'], ['Role Not Added', 'تعذّرت إضافة الرتبة'],
  ['Raid Detected', 'تم كشف هجوم دخول'], ['Raid Protection Ended', 'انتهت حماية الهجوم'], ['New Account Detected', 'حساب جديد'],
  ['Member Banned', 'تم تبنيد عضو'], ['Member Unbanned', 'تم فك الباند'], ['Member Kicked', 'تم طرد عضو'], ['Member Timed Out', 'تم إعطاء تايم اوت'], ['Timeout Removed', 'تم فك التايم اوت'],
  ['Message Deleted', 'تم حذف رسالة'], ['Bulk Delete', 'حذف جماعي للرسائل'], ['Message Edited', 'تم تعديل رسالة'],
  ['Role Created', 'تم إنشاء رتبة'], ['Role Deleted', 'تم حذف رتبة'], ['Role Edited', 'تم تعديل رتبة'], ['Role Permissions Changed', 'تغيّرت صلاحيات رتبة'],
  ['Emoji Added', 'تمت إضافة إيموجي'], ['Emoji Edited', 'تم تعديل إيموجي'], ['Emoji Deleted', 'تم حذف إيموجي'],
  ['Sticker Added', 'تمت إضافة ستيكر'], ['Sticker Edited', 'تم تعديل ستيكر'], ['Sticker Deleted', 'تم حذف ستيكر'],
  ['Channel Created', 'تم إنشاء روم'], ['Channel Deleted', 'تم حذف روم'], ['Channel Edited', 'تم تعديل روم'],
  ['Voice Joined', 'دخول روم صوتي'], ['Voice Left', 'خروج من روم صوتي'], ['Voice Moved', 'تنقل صوتي'],
  ['Voice Server Muted', 'ميوت صوتي من الإدارة'], ['Voice Server Unmuted', 'فك الميوت الصوتي'], ['Voice Server Deafened', 'دفن صوتي من الإدارة'], ['Voice Server Undeafened', 'فك الدفن الصوتي'],
  ['Voice Self Muted', 'العضو كتم المايك'], ['Voice Self Unmuted', 'العضو فتح المايك'], ['Voice Self Deafened', 'العضو قفل السماعة'], ['Voice Self Undeafened', 'العضو فتح السماعة'],
  ['Mass Ban Protection', 'حماية الباند الجماعي'], ['Mass Kick Protection', 'حماية الطرد الجماعي'], ['Role Create Protection', 'حماية إنشاء الرتب'], ['Role Delete Protection', 'حماية حذف الرتب'],
  ['Role Edit Protection', 'حماية تعديل الرتب'], ['Channel Create Protection', 'حماية إنشاء الرومات'], ['Channel Delete Protection', 'حماية حذف الرومات'], ['Channel Edit Protection', 'حماية تعديل الرومات'],
  ['Channel Permissions Protection', 'حماية صلاحيات الرومات'], ['Bot Add Protection', 'حماية دخول البوتات'], ['Dangerous Roles Protection', 'حماية الرتب الخطيرة'],
  ['Webhook Change Protection', 'حماية الويب هوك'], ['Webhook Messages Protection', 'حماية رسائل الويب هوك'], ['Staff Impersonation Protection', 'حماية انتحال الإدارة'],
  ['Hacker Protection Protection', 'حماية المخترقين'], ['Server Settings Protection', 'حماية إعدادات السيرفر'], ['Ban Evasion Protection', 'حماية التهرب من الباند'],
];
const RULES = [['Invite Links', 'روابط الدعوات'], ['Links', 'الروابط'], ['Banned Words', 'الكلمات الممنوعة'], ['Spam', 'السبام'], ['Scam', 'النصب'], ['Mass Mentions', 'المنشن الجماعي'], ['Repeated Characters', 'تكرار الحروف']];
/* أسماء الحقول **هكذا** */
const LABELS = new Map(Object.entries({
  'Account Created': 'تاريخ إنشاء الحساب', 'Account Age': 'عمر الحساب', 'Member Count': 'عدد الأعضاء', Invite: 'الدعوة', 'Invited By': 'دعاه', 'Joined At': 'تاريخ الدخول',
  'Time in Server': 'المدة في السيرفر', Roles: 'الرتب', 'Added By': 'أضافه', Method: 'الطريقة', 'Removed By': 'أزاله', Code: 'الكود', Channel: 'الروم', 'Created By': 'أنشأه',
  'Max Age': 'مدة الصلاحية', 'Max Uses': 'أقصى استخدام', Temporary: 'مؤقتة', Role: 'الرتبة', Reason: 'السبب', 'How to fix': 'طريقة الحل', Action: 'الإجراء',
  'Protection Mode Until': 'وضع الحماية حتى', Handled: 'تم التعامل مع', Failed: 'فشل', Result: 'النتيجة', 'Banned By': 'بنّده', 'Unbanned By': 'فك الباند', 'Kicked By': 'طرده',
  'Timed Out By': 'أعطاه التايم اوت', Until: 'ينتهي', Duration: 'المدة', Sent: 'وقت الإرسال', 'Deleted By': 'حذفه', Content: 'المحتوى', Images: 'الصور', Files: 'الملفات',
  Authors: 'أصحاب الرسائل', Before: 'قبل', After: 'بعد', Name: 'الاسم', Color: 'اللون', Hoisted: 'ظاهرة منفصلة', Mentionable: 'قابلة للمنشن', 'Edited By': 'عدّله',
  Granted: 'صلاحيات أضيفت', Removed: 'صلاحيات انسحبت', 'Administrator granted!': 'تنبيه: انعطت صلاحية Administrator!', 'Changed By': 'غيّرها', Type: 'النوع',
  'Allowed Roles': 'الرتب المسموحة', Description: 'الوصف', Tags: 'الوسوم', Category: 'التصنيف', Topic: 'الموضوع', NSFW: 'محتوى حساس', Slowmode: 'الوضع البطيء',
  Bitrate: 'جودة الصوت', 'User Limit': 'حد الأعضاء', Added: 'أضيفت', Edited: 'تعدلت', 'Moved By': 'نقله', From: 'من', To: 'إلى', By: 'بواسطة',
  Count: 'العدد', Punishment: 'العقوبة', Reverted: 'تم التراجع', Target: 'المستهدف', Changes: 'التغييرات', Overwrites: 'الصلاحيات', 'Given To': 'انعطت لـ', Permissions: 'الصلاحيات',
  'Permissions Added': 'صلاحيات أضيفت', 'New Role': 'رتبة جديدة', Bot: 'البوت', 'Bot Action': 'إجراء البوت', 'Adder Punishment': 'عقوبة اللي أضافه',
  'Webhook Created': 'ويب هوك جديد', 'Webhook Updated': 'تعديل ويب هوك', 'Webhook Deleted': 'حذف ويب هوك', Webhook: 'الويب هوك', Message: 'الرسالة', 'Total caught': 'إجمالي المصيدين',
  Impersonating: 'ينتحل شخصية', Server: 'السيرفر', 'Similar To': 'يشبه المحظور', Match: 'وجه التشابه',
}));
/* قيم ثابتة كاملة داخل `...` */
const VALUES = new Map(Object.entries({
  Unknown: 'غير معروف', None: 'لا يوجد', Never: 'أبداً', Unlimited: 'غير محدود', Yes: 'نعم', No: 'لا', Kicked: 'طرد', Banned: 'باند', Left: 'غادر', Animated: 'متحرك', Static: 'ثابت',
  Everyone: 'الكل', 'Not set': 'غير محددة', 'Server Owner (Fallback)': 'مالك السيرفر (احتياطي)', 'Unknown (sent before the bot started logging)': 'غير معروف (انرسلت قبل ما يبدأ البوت بالتسجيل)',
  'Alert Only': 'تنبيه فقط', Timeout: 'تايم اوت', Kick: 'طرد', Ban: 'باند', 'Give Role': 'إعطاء رتبة', 'Ban (fixed)': 'باند ثابت', 'Unknown author': 'كاتب غير معروف',
  'Unknown (needs View Audit Log)': 'غير معروف (يحتاج View Audit Log)', '(no text)': '(بدون نص)',
  GuildText: 'كتابي', GuildVoice: 'صوتي', GuildCategory: 'تصنيف', GuildAnnouncement: 'إعلانات', GuildStageVoice: 'ستيج', GuildForum: 'منتدى',
}));
/* صلاحيات ديسكورد */
const PERMS = {
  Administrator: 'مسؤول كامل', ManageGuild: 'إدارة السيرفر', ManageRoles: 'إدارة الرتب', ManageChannels: 'إدارة الرومات', ManageWebhooks: 'إدارة الويب هوك', BanMembers: 'تبنيد الأعضاء',
  KickMembers: 'طرد الأعضاء', ModerateMembers: 'تايم اوت للأعضاء', ManageMessages: 'إدارة الرسائل', ManageNicknames: 'إدارة الأسماء', MentionEveryone: 'منشن الكل', ViewChannel: 'رؤية الروم',
  SendMessages: 'إرسال الرسائل', Connect: 'دخول الصوت', Speak: 'التحدث', MuteMembers: 'ميوت الأعضاء', DeafenMembers: 'دفن الأعضاء', MoveMembers: 'سحب الأعضاء', ViewAuditLog: 'سجل التدقيق',
  CreateInstantInvite: 'إنشاء دعوة', EmbedLinks: 'تضمين الروابط', AttachFiles: 'إرفاق الملفات', ReadMessageHistory: 'قراءة السجل', AddReactions: 'إضافة رياكشن',
};
/* جمل خارج `...` */
const PHRASES = [
  [/Unknown \(no Audit Log permission\)/g, 'غير معروف (ما عندي صلاحية سجل التدقيق)'], [/Missing permission \/ role hierarchy/g, 'صلاحية ناقصة أو رتبة البوت أقل'],
  [/Auto role was not found \(it may have been deleted\)/g, 'الرتبة التلقائية غير موجودة (يمكن انحذفت)'], [/Choose a new auto role from the !welcome panel/g, 'اختر رتبة تلقائية جديدة من لوحة !welcome'],
  [/The bot is missing the Manage Roles permission/g, 'البوت ما عنده صلاحية Manage Roles'], [/Give the bot the Manage Roles permission/g, 'أعط البوت صلاحية Manage Roles'],
  [/The role is above the bot's highest role, or it is a managed role/g, 'الرتبة أعلى من رتبة البوت أو رتبة نظام'], [/Move the bot role above the auto role/g, 'ارفع رتبة البوت فوق الرتبة التلقائية'],
  [/The member left before the role could be assigned/g, 'العضو غادر قبل ما تنعطى الرتبة'], [/Discord API error after 5 attempts/g, 'خطأ من ديسكورد بعد 5 محاولات'],
  [/Check the bot permissions and try again/g, 'تأكد من صلاحيات البوت وحاول مرة ثانية'],
  [/A new invite link was created/g, 'تم إنشاء رابط دعوة جديد'], [/An invite link was deleted/g, 'تم حذف رابط دعوة'],
  [/\*\*(\d+)\*\* messages deleted/g, 'تم حذف **$1** رسالة'], [/\*\*(\d+)\*\* members joined within \*\*(\d+)s\*\*/g, 'دخل **$1** أعضاء خلال **$2** ثانية'],
  [/\(attached below\)/g, '(مرفقة تحت)'], [/via command/g, 'عن طريق الأمر'], [/\+(\d+) more permission changes/g, '+$1 تعديلات صلاحيات أخرى'],
  [/Delete failed/g, 'فشل الحذف'], [/Deleted (\d+) message\(s\)/g, 'تم حذف $1 رسالة'], [/Message ID/g, 'آيدي الرسالة'], [/\[Jump\]/g, '[انتقال]'], [/Manage Messages/g, 'إدارة الرسائل'], [/Member #/g, 'العضو رقم '], [/Current count: (\d+) members/g, 'العدد الحالي: $1 عضو'],
  [/Discord invite link/g, 'رابط دعوة ديسكورد'], [/Link in message/g, 'رابط في الرسالة'], [/Banned word:/g, 'كلمة ممنوعة:'], [/Scam \/ fake giveaway text/g, 'نص نصب أو قيف أواي مزيف'],
  [/Scam image match \(distance ([\d/]+)\)/g, 'صورة نصب مطابقة (الفرق $1)'], [/(Character|Pattern) "(.*?)" repeated (\d+) times \(max (\d+)\)/g, 'تكرار "$2" $3 مرة (الحد $4)'],
  [/(\d+) mentions in one message \(max (\d+)\)/g, '$1 منشن برسالة وحدة (الحد $2)'], [/(\d+) mentions in (\d+)s \(max (\d+)\)/g, '$1 منشن خلال $2 ثانية (الحد $3)'],
  [/(\d+) messages in (\d+)s/g, '$1 رسائل خلال $2 ثانية'], [/(\d+) emojis in one message/g, '$1 إيموجي برسالة وحدة'], [/(Sticker|Media) spam \((\d+)\+[^)]*?in (\d+)s\)/g, 'سبام ستيكرات/ملفات ($2+ خلال $3 ثانية)'],
  [/Invite Links:/g, 'الدعوات:'], [/Timeout:/g, 'تايم اوت:'], [/Kick:/g, 'طرد:'], [/Ban:/g, 'باند:'], [/\bDone\b/g, 'تم'], [/Alert only/g, 'تنبيه فقط'], [/already punished/g, 'معاقَب مسبقاً'],
  [/not in server/g, 'مو بالسيرفر'], [/\bDeleted\b( \+ webhook removed)?/g, (m, w) => (w ? 'تم الحذف + حذف الويب هوك' : 'تم الحذف')], [/\(min /g, '(الأدنى '], [/\(limit /g, '(الحد '],
  [/\bin `(\d+)s`/g, 'خلال `$1` ثانية'], [/\) *days\b/g, ') يوم'], [/` days\b/g, '` يوم'], [/\((\d+) min\)/g, '($1 دقيقة)'], [/\bUnknown\b/g, 'غير معروف'],
  [/Username (?=`)/g, 'اليوزر '], [/Name (?=`)/g, 'الاسم '], [/Avatar identical/g, 'نفس الصورة'], [/Avatar similar \(distance ([\d/]+)\)/g, 'صورة شبيهة (الفرق $1)'],
];
const CHANGES = [[/\bpermissions changed\b/g, 'تغيّرت الصلاحيات'], [/\btopic changed\b/g, 'تغيّر الموضوع'], [/\bcategory changed\b/g, 'تغيّر التصنيف'], [/\bicon changed\b/g, 'تغيّرت الصورة'],
  [/\bbanner\/splash changed\b/g, 'تغيّر البنر أو الخلفية'], [/\bdescription \(bio\) changed\b/g, 'تغيّر الوصف'], [/\(no auto-revert\)/g, '(بدون تراجع تلقائي)'], [/\b(\w+)ChannelId changed\b/g, 'تغيّر روم $1'],
  [/\bname (?=`)/g, 'الاسم '], [/\bcolor (?=`)/g, 'اللون '], [/\bhoist (?=`)/g, 'ظاهرة منفصلة '], [/\bmentionable (?=`)/g, 'المنشن '], [/\bslowmode (?=`)/g, 'الوضع البطيء '], [/\buser limit (?=`)/g, 'حد الأعضاء ']];
const UNITS = { minutes: 'دقيقة', hours: 'ساعة', days: 'يوم', weeks: 'أسبوع', months: 'شهر' };
const USER_FIELDS = new Set(['Name', 'Topic', 'Description', 'Tags', 'Category', 'Reason']);

const NAME_VALUES = new Set(['Role', 'New Role', 'Bot', 'Webhook', 'Webhook Created', 'Webhook Updated', 'Webhook Deleted', 'Server', 'Code', 'Invite']);
const PLAIN = new Set(['Unknown author', 'Unknown (sent before the bot started logging)', 'Unknown', 'Not set']);

/* العربي → الإنجليزي (الأجزاء المكتوبة أصلاً بالعربي: الرتب المحمية • الرتب الخاصة • أسماء العقوبات) */
const AR_EN = [
  ['رتبة محمية أُعطيت (مصرّح)', 'Protected role granted (authorized)'], ['رتبة محمية سُحبت (مصرّح)', 'Protected role removed (authorized)'], ['محاولة غير مصرّح بها', 'Unauthorized attempt'],
  ['تم منع محاولة قبل التنفيذ', 'Attempt blocked before execution'], ['تنبيه الرتب المحمية', 'Protected roles warning'], ['رتبة جديدة أُضيفت للحماية', 'New role added to protection'], ['رتبة محمية انحذفت', 'Protected role deleted'],
  ['**المنفّذ:**', '**Executor:**'], ['**العضو:**', '**Member:**'], ['**الرتبة:**', '**Role:**'], ['**المجموعة:**', '**Group:**'], ['**الفعل:**', '**Action:**'], ['**الحالة:**', '**Status:**'], ['**النتيجة:**', '**Result:**'],
  ['إعطاء رتبة محمية', 'Grant protected role'], ['سحب رتبة محمية', 'Remove protected role'], ['مصرّح له — بدون تدخّل من البوت', 'Authorized — no action taken'],
  ['تم سحب الرتبة من العضو', 'Role removed from the member'], ['تمت إعادة الرتبة للعضو', 'Role restored to the member'], ['البوت رفض التنفيذ — المنفّذ غير مصرّح له', 'Bot refused — executor not authorized'],
  ['ما عندي صلاحية — رتبة البوت لازم تكون أعلى من الرتبة المحمية', 'Missing permission — the bot role must be above the protected role'],
  ['البوت يحتاج صلاحية **View Audit Log** لمعرفة من أعطى/سحب الرتبة. بدونها ما يقدر يحمي مجموعة', 'The bot needs **View Audit Log** to know who changed the role. Without it, it cannot protect the group'],
  ['أُزيلت من الرتب المحمية.', 'Removed from protected roles.'], ['أُزيلت من الرتب المصرّح لها.', 'Removed from authorized roles.'], ['المجموعة ما عاد فيها رتب محمية.', 'The group has no protected roles left.'],
  ['رتبة خاصة جديدة', 'New special role'], ['**تم الإنشاء بواسطة**', '**Created by**'], ['**إلى**', '**To**'], ['**الرتبة**', '**Role**'], ['**الوقت**', '**Time**'], ['سجل انشاء الرتب الخاصة', 'Special role creation log'],
  ['تنبيه باللوق فقط', 'Log alert only'], ['سحب الرتب الخطيرة', 'Strip dangerous roles'], ['طرد + مسح رسائله (سوفت باند)', 'Softban (kick + delete messages)'], ['تغيير النك نيم', 'Change nickname'],
  ['حذف الرسالة فقط', 'Delete message only'], ['حذف + تايم اوت', 'Delete + timeout'], ['تايم اوت فقط', 'Timeout only'], ['حذف + طرد', 'Delete + kick'], ['حذف + باند', 'Delete + ban'], ['لاشيء', 'Nothing'],
  ['تايم اوت', 'Timeout'], ['طرد', 'Kick'], ['باند', 'Ban'], ['كتب في روم حماية المخترقين', 'wrote in the hacker-protection channel'], ['— لم أعاقبه.', '— not punished.'],
  ['**موثوق/مالك**', '**Trusted/Owner**'], ['**مستثنى**', '**Exempt**'], ['بصمة محفوظة بقاعدة النصب', 'fingerprint saved to scam database'], ['عرض الرسائل', 'View messages'],
];

const TITLE_AR = new Map(TITLES), LABEL_AR = LABELS;
const stripIcon = (s) => { const m = /^((?::ic-[a-z0-9]+:|\p{Extended_Pictographic}\uFE0F?)\s*)?(.*)$/u.exec(s); return [m[1] || '', m[2]]; };

function titleAr(line) {
  const m = /^(#+ )(.*)$/.exec(line); if (!m) return line;
  const [ic, text] = stripIcon(m[2]);
  const am = /^AutoMod — (.*)$/.exec(text);
  if (am) return `${m[1]}${ic}الحماية التلقائية — ${new Map(RULES).get(am[1]) || am[1]}`;
  return `${m[1]}${ic}${TITLE_AR.get(text) || text}`;
}
function lineAr(line) {
  if (line.startsWith('#')) return titleAr(line);
  let label = '';
  line = line.replace(/\*\*([^*]+)\*\*/, (all, l) => { if (!LABEL_AR.has(l)) return all; label = l; return `**${LABEL_AR.get(l)}**`; });
  if (label === 'Content' || label === 'Message') { const cut = line.indexOf('\n'); if (cut > 0) return line; }
  /* داخل `...` تطابق كامل فقط حتى ما نغيّر أسماء الناس */
  return line.split(/(`[^`]*`)/).map((part) => {
    if (part.startsWith('`')) {
      const v = part.slice(1, -1);
      if (USER_FIELDS.has(label)) return v === 'None' ? '`لا يوجد`' : part;
      if (NAME_VALUES.has(label) && v !== 'Unknown') return part;
      /* سطر بدون اسم حقل (رأس البطاقة): فيه أسماء أشخاص/رتب — ما نترجم إلا الثابت والصلاحيات */
      if (!label && !(PLAIN.has(v) && !line.includes('<@') && v !== 'Unknown') && !(PERMS[v] && line.includes('→'))) return part;
      if (VALUES.has(v)) return `\`${VALUES.get(v)}\``;
      if (PERMS[v]) return `\`${PERMS[v]}\``;
      const list = v.split(', '); if (list.length > 1 && list.every((x) => PERMS[x])) return `\`${list.map((x) => PERMS[x]).join('، ')}\``;
      const d = /^(\d+) (minutes|hours|days|weeks|months)$/.exec(v); if (d) return `\`${d[1]} ${UNITS[d[2]]}\``;
      return part;
    }
    return part;
  }).join('').split(/(`[^`]*`|<[^>]*>)/).map((part) => {
    if (/^[`<]/.test(part) || (USER_FIELDS.has(label) && label !== 'Reason')) return part;
    for (const [re, to] of PHRASES) part = part.replace(re, to);
    if (label === 'Changes') for (const [re, to] of CHANGES) part = part.replace(re, to);
    return part;
  }).join('')
    .replace(/(?<=` )days\b/g, 'يوم').replace(/(Character|Pattern) "(.*?)" repeated (\d+) times \(max (\d+)\)/g, 'تكرار "$2" $3 مرة (الحد $4)')
    .replace(/(Username|Name) (?=`)/g, (m, w) => (label === 'Match' ? (w === 'Name' ? 'الاسم ' : 'اليوزر ') : m))
    .replace(/\bin (?=`[^`]*s`)/g, 'خلال ');
}
function lineEn(line) { for (const [a, e] of AR_EN) line = line.split(a).join(e); return line; }

function text(content, lang) {
  let keep = false;
  return content.split('\n').map((l) => {
    if (keep) return l;                       // بعد >>> كل الباقي نص العضو
    if (l.startsWith('>>> ')) { keep = true; return l; }
    if (l.startsWith('> ')) return l;         // اقتباس من رسالة عضو
    const i = l.indexOf('>>> '); if (i >= 0) { keep = true; return (lang === 'en' ? lineEn : lineAr)(l.slice(0, i)) + l.slice(i); }
    return (lang === 'en' ? lineEn : lineAr)(l);
  }).join('\n');
}
function walk(c, lang) {
  if (c.type === 10 && c.content) c.content = text(c.content, lang).slice(0, 4000);
  if (c.type === 2 && c.label && lang === 'en') c.label = lineEn(c.label);
  for (const x of c.components || []) walk(x, lang);
  return c;
}
/* box: ContainerBuilder → نفس البطاقة كـ JSON بلغة السيرفر. لو صار أي خطأ ترجع الأصلية */
module.exports = function translate(box, lang) {
  try { return walk(JSON.parse(JSON.stringify(box.toJSON())), lang === 'en' ? 'en' : 'ar'); } catch (e) { console.error('[loglang]', e.message); return box; }
};
