# erffanhub-bot

ربات تلگرام [Erffan Hub](https://t.me/erffan_hub) روی Telegram
Serverless؛ فقط پیام استارت.

یک کار انجام می‌دهد: در چت خصوصی، `/start` یا هر پیامی یک پیام
خوشامد با دکمه‌های دایرکت کانال، کانال، گروه بحث و کمک و سایت
نشان می‌دهد. سؤال و ساخته از دایرکت کانال فرستاده می‌شود؛ ربات
فقط راهنماست. گروه و کانال را کاملاً نادیده می‌گیرد و هیچ حق
ادمینی لازم ندارد.

## دیپلوی

۱. **Direct Messages** کانال را روشن کن.
۲. `git pull`
۳. `npx tgcloud push --force`
۴. پاک‌سازی یک‌باره: `npx tgcloud migrate` را اجرا کن و حذف
هر جدول قدیمی را که با هشدار می‌پرسد تأیید کن؛ فقط جدول
`settings` می‌ماند.

لینک‌های اختیاری در `tgcloud/lib/config.js` هستند
(`CHANNEL_URL`، `GROUP_URL`، `SITE_URL`)؛ خالی یعنی پیش‌فرض.

## تست

```sh
npm test
npm run check
```

## Me

- GitHub: https://github.com/erffanhub-00
- Telegram: https://t.me/erffan_hub
