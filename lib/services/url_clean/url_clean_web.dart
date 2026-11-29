import 'package:web/web.dart' as web;

void clearUrlFragment() {
  final loc = web.window.location;
  web.window.history.replaceState(null, '', '${loc.pathname}${loc.search}');
}
