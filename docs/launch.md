# Going live

You need [Node.js](https://nodejs.org) (the LTS version) and the Google account that owns the Firebase project
`silken-sight-5mn89`.

1. In the Firebase console, [turn on Email/Password sign-in](https://console.firebase.google.com/project/silken-sight-5mn89/authentication/providers)
   and [upgrade to the Blaze plan](https://console.firebase.google.com/project/silken-sight-5mn89/usage/details)
   (the booking functions need it).
2. In a terminal, in the project folder (for example `cd /d D:\EasyBook` in Command Prompt), run:

   ```
   node scripts/launch.mjs
   ```

   It installs what it needs, asks you to sign in to Firebase if you haven't, creates the QR pass keys, and puts the
   site at https://silken-sight-5mn89.web.app. If something is missing, it stops and says what to fix.
3. Sign up on the site, then in the console open **Firestore**, pick the database whose name starts with
   `ai-studio-`, and set `role` to `ADMIN` on your `users` document. Reload the site.
4. Try it with a second account before sharing the link: register, open the pass, check in, issue a certificate.

**Updating later:** get the new code with `git pull`, then run the same command. It is safe to run as often as you
like. To use another Google account, add `--sign-in`.

**QR pass keys:** the private key is stored only in Firebase, as the secret `QR_SIGNING_PRIVATE_KEY`. The public one is
in `.env.production.local`. The command never replaces them, because every pass already given out would stop working.

For a ticket with a price, add your UPI ID in the event wizard or the event's **Payments** tab. Before sharing the link, pay
₹1 to a test event from a phone, enter the reference number, and confirm it in the Payments tab.

If you deploy by hand, deploy the functions before the rules. The rules refuse registrations made by the browser,
so the app cannot take bookings until the functions are live.

## Testing locally

`npm run emulators` starts local Auth, Firestore and Functions (needs Java 21+). Make a test pair of keys with
`node scripts/generate-qr-keys.mjs`. Put `QR_SIGNING_PRIVATE_KEY=<private key>` in `functions/.secret.local`, and
`VITE_USE_EMULATORS=true` and `VITE_QR_PUBLIC_KEY=<public key>` in `.env.local`, then run `npm run dev`. Nothing touches
the live project.

`npm run test:launch` tests the launch command against a stand-in for Firebase.
