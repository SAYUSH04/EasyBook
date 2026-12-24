# Going live

Run these from the repository root, signed in with `npx firebase login` as an owner of the
Firebase project `silken-sight-5mn89` (set in `.firebaserc`).

1. In the [Firebase console](https://console.firebase.google.com/project/silken-sight-5mn89), turn on
   **Authentication > Sign-in method > Email/Password**, and upgrade the project to the **Blaze** plan
   (Cloud Functions need it).
2. Install: `bun install` and `npm --prefix functions ci`.
3. Create the pass-signing keys once: `node scripts/generate-qr-keys.mjs`. Keep the private one out of git.
   - `npx firebase functions:secrets:set QR_SIGNING_PRIVATE_KEY` and paste the private key.
   - Put `VITE_QR_PUBLIC_KEY=<public key>` in a file named `.env.production.local`.
4. Build and deploy: `npm run build && npx firebase deploy --only firestore:rules,functions,hosting`.
   The site is then at https://silken-sight-5mn89.web.app.
5. Sign up on the site, then in the console open **Firestore**, pick the database whose name starts with
   `ai-studio-`, and set `role` to `ADMIN` on your `users` document. Reload the site.
6. Try it with a second account before sharing the link: register, open the pass, check in, issue a certificate.

For a ticket with a price, add your UPI ID in the event wizard or the event's **Payments** tab. Before sharing the link, pay
₹1 to a test event from a phone, enter the reference number, and confirm it in the Payments tab.

Deploy the rules and functions together. The new rules refuse registrations made by the browser, so the
app cannot take bookings until the functions are live.

## Testing locally

`npm run emulators` starts local Auth, Firestore and Functions (needs Java 21+). Put
`QR_SIGNING_PRIVATE_KEY=<private key>` in `functions/.secret.local`, and `VITE_USE_EMULATORS=true` and
`VITE_QR_PUBLIC_KEY=<public key>` in `.env.local`, then run `npm run dev`. Nothing touches the live project.
