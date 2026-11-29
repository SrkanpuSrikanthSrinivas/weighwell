import 'dart:async';
import 'dart:convert';

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../state/app_state.dart';
import 'cloud_sync.dart';
import 'session.dart';
import 'url_clean/url_clean.dart';

/// Sign-in with Google or an email link through our own backend
/// (backend/api/auth/*), and keeping the signed-in person's data synced to
/// Neon Postgres via backend/api/records.js.
class AuthService extends ChangeNotifier {
  AuthService(this._state) {
    _state.onUnauthorized = () {
      lastError = 'Your session has ended. Please sign in again.';
      signOut();
    };
  }

  final AppState _state;
  final _store = const FlutterSecureStorage();
  static const _kToken = 'session_token';
  static const _kAccountsOn = 'accounts_on';

  bool _enabled = false;
  bool _google = false;
  bool _email = false;
  bool _restoring = true;
  Map<String, dynamic>? _payload;
  StreamSubscription<Uri>? _links;
  String? _lastLinkToken;

  /// Shown on the sign-in screen (e.g. "Google sign-in was cancelled").
  String? lastError;

  /// False until the backend has a database and sign-in secret: the app
  /// then runs on this device only (handy while setting things up).
  bool get enabled => _enabled;
  bool get googleAvailable => _google;
  bool get emailAvailable => _email;

  /// True while we load the signed-in person's data.
  bool get restoring => _restoring;

  bool get signedIn => !_enabled || _payload != null;

  String get email => (_payload?['email'] as String?) ?? '';

  String get displayName {
    final name = (_payload?['name'] as String?)?.trim() ?? '';
    return name.isNotEmpty ? name : email;
  }

  String get firstName => displayName.split(RegExp(r'[\s@]')).first;

  String get _webRedirect => '${Uri.base.origin}${Uri.base.path}';
  String get _redirect => kIsWeb ? _webRedirect : AppConfig.mobileRedirect;

  Future<void> start() async {
    if (!AppConfig.hasApi) {
      _restoring = false;
      return;
    }

    // 1. Web: did the sign-in just come back in the address bar?
    String? incoming;
    if (kIsWeb) {
      final f = _fragment(Uri.base);
      incoming = f['token'];
      if (f['error'] != null) lastError = f['error'];
      if (f.isNotEmpty) clearUrlFragment();
    }

    // 2. A session saved from before.
    final stored = await _safeRead(_kToken);

    // 3. Which sign-in options does the server offer?
    try {
      final r = await http.get(Uri.parse('${AppConfig.api}/auth/config')).timeout(const Duration(seconds: 6));
      final j = jsonDecode(r.body) as Map<String, dynamic>;
      _enabled = j['accounts'] == true;
      _google = j['google'] == true;
      _email = j['email'] == true;
      await _safeWrite(_kAccountsOn, _enabled ? '1' : '0');
    } catch (_) {
      // Offline: remember what we knew last time.
      _enabled = (await _safeRead(_kAccountsOn)) == '1' || stored != null;
      _google = _email = _enabled;
    }

    if (_enabled) {
      if (incoming != null && Session.decode(incoming) != null) {
        await _useToken(incoming);
      } else if (stored != null && Session.decode(stored) != null) {
        Session.token = stored;
        _payload = Session.decode(stored);
      }
    }

    if (_enabled && _payload != null) {
      unawaited(_attach());
    } else {
      _restoring = false;
    }

    // 4. Phones: sign-in comes back as com.aiqeacademy.weighwell://login-callback/#token=…
    if (!kIsWeb) {
      final appLinks = AppLinks();
      _links = appLinks.uriLinkStream.listen(_onLink, onError: (_) {});
      try {
        final first = await appLinks.getInitialLink();
        if (first != null) _onLink(first);
      } catch (_) {}
    }
    notifyListeners();
  }

  static Map<String, String> _fragment(Uri uri) {
    if (uri.fragment.isEmpty) return const {};
    try {
      return Uri.splitQueryString(uri.fragment);
    } catch (_) {
      return const {};
    }
  }

  Future<void> _onLink(Uri uri) async {
    if (uri.scheme != 'com.aiqeacademy.weighwell') return;
    final f = _fragment(uri);
    final token = f['token'];
    if (f['error'] != null) {
      lastError = f['error'];
      notifyListeners();
      return;
    }
    if (token == null || token == _lastLinkToken || Session.decode(token) == null) return;
    _lastLinkToken = token;
    _enabled = true;
    await _useToken(token);
    lastError = null;
    await _attach();
  }

  Future<void> _useToken(String token) async {
    Session.token = token;
    _payload = Session.decode(token);
    await _safeWrite(_kToken, token);
  }

  Future<void> _attach() async {
    final uid = _payload?['sub'] as String?;
    if (uid == null) return;
    _restoring = true;
    notifyListeners();
    await _state.attachCloud(ApiBackend(userId: uid));
    _restoring = false;
    notifyListeners();
  }

  Future<void> signInWithGoogle() async {
    lastError = null;
    final url = Uri.parse('${AppConfig.api}/auth/google/start')
        .replace(queryParameters: {'redirect': _redirect});
    final ok = await launchUrl(
      url,
      mode: kIsWeb ? LaunchMode.platformDefault : LaunchMode.externalApplication,
      webOnlyWindowName: kIsWeb ? '_self' : null,
    );
    if (!ok) throw Exception('Could not open the browser');
  }

  Future<void> sendEmailLink(String email) async {
    lastError = null;
    final r = await http
        .post(
          Uri.parse('${AppConfig.api}/auth/email/start'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({'email': email.trim(), 'redirect': _redirect}),
        )
        .timeout(const Duration(seconds: 15));
    if (r.statusCode != 200) {
      String msg = 'Could not send the email';
      try {
        msg = (jsonDecode(r.body) as Map<String, dynamic>)['error'] as String? ?? msg;
      } catch (_) {}
      throw Exception(msg);
    }
  }

  Future<void> signOut() async {
    await _state.detachCloud();
    Session.token = null;
    _payload = null;
    await _safeDelete(_kToken);
    notifyListeners();
  }

  /// Deletes all saved data and the account itself (App Store requirement).
  Future<void> deleteAccount() async {
    // 1. Remove the data rows and wipe this device (fails safely if offline).
    await _state.deleteCloudData();
    // 2. Remove the account itself.
    final r = await http
        .delete(Uri.parse('${AppConfig.api}/account'), headers: apiHeaders())
        .timeout(const Duration(seconds: 20));
    if (r.statusCode != 200 && r.statusCode != 401) {
      throw Exception('Delete failed (${r.statusCode})');
    }
    Session.token = null;
    _payload = null;
    await _safeDelete(_kToken);
    notifyListeners();
  }

  // Secure storage can fail on some browsers; never let that crash sign-in.
  Future<String?> _safeRead(String k) async {
    try {
      return await _store.read(key: k);
    } catch (_) {
      return null;
    }
  }

  Future<void> _safeWrite(String k, String v) async {
    try {
      await _store.write(key: k, value: v);
    } catch (_) {}
  }

  Future<void> _safeDelete(String k) async {
    try {
      await _store.delete(key: k);
    } catch (_) {}
  }

  @override
  void dispose() {
    _links?.cancel();
    super.dispose();
  }
}
