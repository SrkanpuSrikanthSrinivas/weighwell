/// App settings. Fill in once and push — no Codemagic variables needed.
///
/// This is only your backend's public address. Secrets (database URL,
/// Google client secret, AI key, sign-in secret) live ONLY in Vercel.
///
/// You can still override it at build time:
///   flutter run --dart-define=API_BASE=https://other.vercel.app/api
class AppConfig {
  // Your Vercel backend, ending in /api
  // e.g. 'https://weighwell-backend.vercel.app/api'
  static const String _apiBase = 'https://weighwell-backend.vercel.app/api';

  // ---------------------------------------------------------------------

  static const String apiBase = String.fromEnvironment('API_BASE', defaultValue: _apiBase);

  /// Older builds used RECOGNIZE_URL; still honoured.
  static const String _legacyRecognize = String.fromEnvironment('RECOGNIZE_URL');

  static String get api {
    if (apiBase.isNotEmpty) return apiBase.replaceAll(RegExp(r'/+$'), '');
    if (_legacyRecognize.isNotEmpty) return _legacyRecognize.replaceAll(RegExp(r'/recognize/?$'), '');
    return '';
  }

  static bool get hasApi => api.isNotEmpty;

  /// Where sign-in returns to on phones. The backend only accepts this
  /// address and the web origins listed in ALLOWED_WEB_ORIGINS.
  static const String mobileRedirect = 'com.aiqeacademy.weighwell://login-callback/';
}
