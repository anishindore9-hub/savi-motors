# SAVI MOTORS Android app (FCM)

This Android project wraps the SAVI MOTORS website in a native Android WebView and adds Firebase Cloud Messaging (FCM) push notifications with the `savi_updates` notification channel.

## Firebase configuration

1. In Firebase Console, open the SAVI MOTORS Android app registered as `com.savimotors.app`.
2. Download `google-services.json`.
3. In GitHub repository settings, create the Actions secret `GOOGLE_SERVICES_JSON` using the complete file contents.
4. Do not commit `google-services.json` to this public repository.

## Free notification setup

- The Android app saves its FCM token under the signed-in user's own `staffWorkspace/staffData/{uid}/deviceTokens` path using that user's Firebase ID token and the existing Realtime Database rules.
- The `SAVI MOTORS Free Push Notifications` GitHub Actions workflow runs every five minutes and uses the `FIREBASE_SERVICE_ACCOUNT` repository secret to read new staff records and send FCM notifications.
- The first scheduled run creates a baseline and does not send notifications for old records.
- Notifications may be delayed by five minutes or more. GitHub Actions scheduled runs are not guaranteed to start at the exact minute.
- No Firebase Cloud Functions deployment or Firebase Blaze billing is needed for this polling approach.

## Build the APK

Open **Actions → Build SAVI MOTORS Android APK → Run workflow**. The workflow builds a debug APK and uploads it as the `savi-motors-debug-apk` artifact.

## Important

Both repository secrets must remain private. Do not paste their values into chat or commit the corresponding JSON files. Notifications require the updated APK to be installed, Android notification permission to be enabled, and the GitHub scheduled workflow to complete successfully.
