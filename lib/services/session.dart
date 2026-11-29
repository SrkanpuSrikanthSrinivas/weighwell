import 'dart:convert';

/// The signed-in person's session token (issued by our own backend).
class Session {
  static String? token;

  /// Contents of the token: sub (user id), email, name, exp.
  static Map<String, dynamic>? decode(String? t) {
    if (t == null) return null;
    final parts = t.split('.');
    if (parts.length != 3) return null;
    try {
      final json = utf8.decode(base64Url.decode(base64Url.normalize(parts[1])));
      final p = jsonDecode(json) as Map<String, dynamic>;
      final exp = (p['exp'] as num?)?.toInt() ?? 0;
      if (exp * 1000 < DateTime.now().millisecondsSinceEpoch) return null; // expired
      if (p['typ'] != 'session' || p['sub'] is! String) return null;
      return p;
    } catch (_) {
      return null;
    }
  }
}

/// Headers for calls to our backend.
Map<String, String> apiHeaders() => {
      'Content-Type': 'application/json',
      if (Session.token != null) 'Authorization': 'Bearer ${Session.token}',
    };
