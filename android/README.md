# SAVI MOTORS Android app (FCM)

This Android project wraps the existing SAVI MOTORS website in a native Android WebView and adds Firebase Cloud Messaging (FCM) push notifications with the `savi_updates` notification channel.

## Firebase configuration

1. In Firebase Console, open the SAVI MOTORS Android app registered as `com.savimotors.app`.
2. Download `google-services.json`.
3. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**.
4. Create a secret named `GOOGLE_SERVICES_JSON` and paste the complete contents of the downloaded file.
5. Do not commit `google-services.json` to this public repository.

## Build the APK

After adding the secret, open **Actions → Build SAVI MOTORS Android APK → Run workflow**. The workflow builds a debug APK and uploads it as the `savi-motors-debug-apk` artifact.

## Push notification backend

The Functions source adds:
- `registerDeviceToken`: verifies the Firebase Auth ID token and permits only the two configured owner accounts or active Staff accounts to register an FCM token.
- `notifyAdminAndStaff`: watches new entries under `staffWorkspace/staffData/{uid}` and sends alerts to the relevant Admin or Staff devices. Existing entries are not replayed.

Deploying Cloud Functions requires Firebase CLI authentication and may require upgrading the Firebase project to the Blaze billing plan. Do not deploy or enable paid billing without the owner's explicit approval. The source code being present in GitHub does not mean push notifications are live yet.

## Current status

The native project and backend source are prepared on the `feature/android-fcm-app` branch. The GitHub Actions build workflow is triggered by this update. The APK still needs a successful Actions build, and the Functions still need an approved deployment.


Build retry triggered after fixing duplicate Activity import.
