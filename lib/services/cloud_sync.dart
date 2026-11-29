import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';
import 'session.dart';

/// One saved thing in the cloud `records` table (see backend/schema.sql).
class CloudRecord {
  const CloudRecord({required this.kind, required this.id, this.data = const {}, this.deleted = false});
  final String kind;
  final String id;
  final Map<String, dynamic> data;
  final bool deleted;

  String get key => '$kind/$id';

  Map<String, dynamic> toJson() => {'kind': kind, 'id': id, 'data': data, 'deleted': deleted};

  factory CloudRecord.fromJson(Map<String, dynamic> j) => CloudRecord(
        kind: j['kind'] as String,
        id: j['id'] as String,
        data: (j['data'] as Map?)?.cast<String, dynamic>() ?? const {},
        deleted: j['deleted'] as bool? ?? false,
      );
}

/// Where records are stored. The real one is our API (Neon); tests use a fake.
abstract class CloudBackend {
  String? get userId;
  Future<List<CloudRecord>> fetchAll();
  Future<void> upsert(List<CloudRecord> records);
  Future<void> deleteEverything();
}

class UnauthorizedException implements Exception {
  const UnauthorizedException();
}

/// Stores records through our own backend (backend/api/records.js), which
/// keeps them in Neon Postgres.
class ApiBackend implements CloudBackend {
  ApiBackend({required String userId, http.Client? client})
      : _userId = userId,
        _client = client ?? http.Client();

  final String _userId;
  final http.Client _client;
  static const _timeout = Duration(seconds: 20);

  Uri _uri([Map<String, String>? q]) => Uri.parse('${AppConfig.api}/records').replace(queryParameters: q);

  void _check(http.Response r) {
    if (r.statusCode == 401) throw const UnauthorizedException();
    if (r.statusCode != 200) throw Exception('Sync error ${r.statusCode}');
  }

  @override
  String? get userId => Session.token == null ? null : _userId;

  @override
  Future<List<CloudRecord>> fetchAll() async {
    final out = <CloudRecord>[];
    int? offset = 0;
    while (offset != null) {
      final r = await _client.get(_uri({'offset': '$offset'}), headers: apiHeaders()).timeout(_timeout);
      _check(r);
      final body = jsonDecode(r.body) as Map<String, dynamic>;
      out.addAll(((body['records'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(CloudRecord.fromJson));
      offset = (body['next'] as num?)?.toInt();
    }
    return out;
  }

  @override
  Future<void> upsert(List<CloudRecord> records) async {
    for (var i = 0; i < records.length; i += 500) {
      final chunk = records.skip(i).take(500).map((r) => r.toJson()).toList();
      final r = await _client
          .post(_uri(), headers: apiHeaders(), body: jsonEncode({'records': chunk}))
          .timeout(_timeout);
      _check(r);
    }
  }

  @override
  Future<void> deleteEverything() async {
    final r = await _client.delete(_uri(), headers: apiHeaders()).timeout(_timeout);
    _check(r);
  }
}

/// Result of merging this device's data with the cloud on sign-in.
class MergeResult {
  const MergeResult({required this.records, required this.toUpload});

  /// What this device should now hold (no deleted records).
  final Map<String, CloudRecord> records;

  /// Local records the cloud does not have yet.
  final List<CloudRecord> toUpload;
}

/// Cloud wins when both sides have the same record; anything only on this
/// device (added offline or before signing in) is kept and uploaded;
/// anything deleted in the cloud is removed here.
MergeResult mergeRecords({required List<CloudRecord> local, required List<CloudRecord> cloud}) {
  final merged = <String, CloudRecord>{};
  final cloudKeys = <String>{};
  for (final c in cloud) {
    cloudKeys.add(c.key);
    if (!c.deleted) merged[c.key] = c;
  }
  final upload = <CloudRecord>[];
  for (final l in local) {
    if (cloudKeys.contains(l.key)) continue;
    merged[l.key] = l;
    upload.add(l);
  }
  return MergeResult(records: merged, toUpload: upload);
}
