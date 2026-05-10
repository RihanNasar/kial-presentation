import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  RefreshControl, StatusBar, Modal, Alert,
  ActivityIndicator, KeyboardAvoidingView, Platform, Dimensions, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import LoadingSpinner from '../../components/LoadingSpinner';
import api, { authAPI } from '../../services/api';

const { width } = Dimensions.get('window');
const CARD_W = (width - 48) / 2;

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmt = (d) => {
  if (!d) return 'N/A';
  return new Date(d).toLocaleDateString('en-IN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
};
const daysLeft = (v) => {
  if (!v) return null;
  return Math.ceil((new Date(v) - new Date()) / 86400000);
};

// ── Status badge ──────────────────────────────────────────────────────────────
const Badge = ({ status, validTo }) => {
  const d = daysLeft(validTo);
  let bg, color, label;
  if (status === 'PENDING')           { bg = '#FEF3C7'; color = '#92400E'; label = 'PENDING'; }
  else if (status === 'REJECTED')     { bg = '#FEE2E2'; color = '#991B1B'; label = 'REJECTED'; }
  else if (d !== null && d < 0)       { bg = '#FEE2E2'; color = '#991B1B'; label = 'EXPIRED'; }
  else if (d !== null && d <= 30)     { bg = '#FEF3C7'; color = '#92400E'; label = 'EXPIRING'; }
  else                                { bg = '#D1FAE5'; color = '#065F46'; label = 'VALID'; }
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5 }}>
      <Text style={{ fontSize: 9, fontFamily: typography.fontBold, color, letterSpacing: 0.6 }}>{label}</Text>
    </View>
  );
};

// ── Certificate Card ──────────────────────────────────────────────────────────
const CertCard = ({ cert, onEdit, onDelete }) => (
  <View style={styles.card}>
    {/* Top: icon + name + badge */}
    <View style={styles.cardTop}>
      <View style={styles.cardIconBox}>
        <Ionicons name="document-text-outline" size={20} color={colors.primary} />
      </View>
      <View style={{ flex: 1, marginLeft: 8 }}>
        <Text style={styles.cardType} numberOfLines={1}>
          {cert.type?.replace(/_/g, ' ')}
        </Text>
        <Text style={styles.cardSubtitle}>CERTIFICATE</Text>
      </View>
      <Badge status={cert.status} validTo={cert.validTo} />
    </View>

    {/* Divider */}
    <View style={styles.cardDivider} />

    {/* Dates */}
    <View style={styles.dateRow}>
      <Ionicons name="calendar-outline" size={12} color={colors.textMuted} />
      <View style={{ marginLeft: 5 }}>
        <Text style={styles.dateLabel}>Issued On</Text>
        <Text style={styles.dateValue}>{fmt(cert.issuedDate || cert.validFrom)}</Text>
      </View>
    </View>
    <View style={[styles.dateRow, { marginTop: 8 }]}>
      <Ionicons name="time-outline" size={12} color={colors.textMuted} />
      <View style={{ marginLeft: 5 }}>
        <Text style={styles.dateLabel}>Valid Until</Text>
        <Text style={styles.dateValue}>{fmt(cert.validTo)}</Text>
      </View>
    </View>

    {/* Divider */}
    <View style={styles.cardDivider} />

    {/* Footer: doc + actions */}
    <View style={styles.cardFooter}>
      {cert.docUrl ? (
        <TouchableOpacity
          style={styles.docViewBtn}
          onPress={() => {
            const base = 'http://192.168.1.2:5000';
            const url = cert.docUrl.startsWith('http') ? cert.docUrl : `${base}${cert.docUrl}`;
            Linking.openURL(url).catch(() => Alert.alert('Cannot open', 'Unable to open document.'));
          }}
        >
          <Ionicons name="eye-outline" size={12} color={colors.primary} />
          <Text style={styles.docViewText}>View Doc</Text>
        </TouchableOpacity>
      ) : (
        <Text style={styles.docText}>No Document</Text>
      )}
      <View style={styles.cardActions}>
        {cert.status === 'PENDING' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
            <Ionicons name="lock-closed" size={12} color="#92400E" />
            <Text style={{ fontSize: 9, fontFamily: typography.fontBold, color: '#92400E' }}>LOCKED</Text>
          </View>
        ) : (
          <TouchableOpacity onPress={() => onEdit(cert)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="create-outline" size={17} color="#94a3b8" />
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => onDelete(cert)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="trash-outline" size={17} color="#cbd5e1" />
        </TouchableOpacity>
      </View>
    </View>
  </View>
);



// ── Add / Edit bottom-sheet modal ─────────────────────────────────────────────
function CertModal({ visible, onClose, onSuccess, editing }) {
  const blank = { type: '', issuedDate: '', validFrom: '', validTo: '' };
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState({ visible: false, mode: 'date', field: null });
  const [certTypes, setCertTypes] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);   // { uri, name, mimeType }
  const [existingDocUrl, setExistingDocUrl] = useState(''); // from editing cert
  const [docRemoved, setDocRemoved] = useState(false);

  useEffect(() => {
    authAPI.getPublicCertificateTypes({ applicableTo: 'STAFF' })
      .then(res => {
        const types = res.data?.data || [];
        setCertTypes(types.map(t => t.name));
      })
      .catch(err => console.warn('Failed to load cert types', err.message));
  }, []);

  useEffect(() => {
    if (editing) {
      setForm({
        type:       editing.type || '',
        issuedDate: editing.issuedDate ? editing.issuedDate.slice(0, 10) : '',
        validFrom:  editing.validFrom  ? editing.validFrom.slice(0, 10)  : '',
        validTo:    editing.validTo    ? editing.validTo.slice(0, 10)    : '',
      });
      setExistingDocUrl(editing.docUrl || '');
    } else {
      setForm(blank);
      setExistingDocUrl('');
    }
    setSelectedFile(null);
    setDocRemoved(false);
  }, [editing, visible]);

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const handlePickDoc = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*', 'application/msword',
               'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      setSelectedFile(result.assets[0]);
    } catch (err) {
      Alert.alert('Error', 'Could not pick file.');
    }
  };

  const handleViewExisting = () => {
    if (!existingDocUrl) return;
    const base = 'http://192.168.1.2:5000';
    const url = existingDocUrl.startsWith('http') ? existingDocUrl : `${base}${existingDocUrl}`;
    Linking.openURL(url).catch(() => Alert.alert('Cannot open', 'Unable to open document.'));
  };

  const handleSave = async () => {
    if (!form.type || !form.validTo) {
      Alert.alert('Required', 'Please select a type and enter the expiry date.');
      return;
    }
    setSaving(true);
    try {
      // Build multipart if a new file was picked, otherwise send JSON
      if (selectedFile) {
        const fd = new FormData();
        fd.append('type', form.type);
        if (form.validFrom)  fd.append('validFrom',  form.validFrom);
        fd.append('validTo', form.validTo);
        if (form.issuedDate) fd.append('issuedDate', form.issuedDate);
        fd.append('document', {
          uri:  selectedFile.uri,
          name: selectedFile.name,
          type: selectedFile.mimeType || 'application/octet-stream',
        });
        if (editing) {
          await api.put(`/staff/certificates/${editing.id}`, fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
        } else {
          await api.post('/staff/certificates', fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
        }
      } else {
        const payload = {
          type:      form.type,
          validFrom: form.validFrom || undefined,
          validTo:   form.validTo,
          issuedDate: form.issuedDate || undefined,
          docUrl:    docRemoved ? null : (existingDocUrl || undefined),
        };
        if (editing) {
          await api.put(`/staff/certificates/${editing.id}`, payload);
        } else {
          await api.post('/staff/certificates', payload);
        }
      }
      onSuccess();
      onClose();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Could not save certificate.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.modalBg}>
          <View style={styles.modalSheet}>
            <View style={styles.modalPill} />

            {/* Header */}
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>{editing ? 'Edit Certificate' : 'New Certificate'}</Text>
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody} showsVerticalScrollIndicator={false}>

              {/* Type selector */}
              <Text style={styles.fLabel}>CERTIFICATE TYPE *</Text>
              <TouchableOpacity style={styles.fSelect} onPress={() => setShowTypes(true)}>
                <Text style={[styles.fSelectText, !form.type && { color: colors.textMuted }]}>
                  {form.type ? form.type.replace(/_/g, ' ') : 'Select type...'}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
              </TouchableOpacity>

              {['issuedDate', 'validFrom', 'validTo'].map(k => (
                <View key={k}>
                  <Text style={styles.fLabel}>{k === 'issuedDate' ? 'ISSUED ON' : k === 'validFrom' ? 'VALID FROM' : 'VALID UNTIL *'}</Text>
                  <TouchableOpacity style={styles.fInput} onPress={() => setShowDatePicker({ visible: true, mode: 'date', field: k })}>
                    <Text style={{ color: form[k] ? colors.text : colors.textMuted, marginTop: 14 }}>{form[k] || 'YYYY-MM-DD'}</Text>
                  </TouchableOpacity>
                </View>
              ))}

              {showDatePicker.visible && (
                <DateTimePicker
                  value={form[showDatePicker.field] ? new Date(form[showDatePicker.field]) : new Date()}
                  mode={showDatePicker.mode}
                  display="default"
                  onChange={(event, selectedDate) => {
                    setShowDatePicker({ visible: false, mode: 'date', field: null });
                    if (event.type === 'set' && selectedDate) {
                      const dateStr = selectedDate.toISOString().split('T')[0];
                      setForm(prev => ({ ...prev, [showDatePicker.field]: dateStr }));
                    }
                  }}
                />
              )}

              {/* Document */}
              <Text style={styles.fLabel}>DOCUMENT (optional)</Text>

              {/* Show existing doc if editing and not removed */}
              {existingDocUrl && !selectedFile && !docRemoved && (
                <View style={styles.fDocAttached}>
                  <Ionicons name="document-text" size={18} color={colors.primary} />
                  <Text style={styles.fDocName} numberOfLines={1}>Existing document</Text>
                  <TouchableOpacity onPress={handleViewExisting} style={styles.fDocBtn}>
                    <Ionicons name="eye-outline" size={15} color={colors.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { setDocRemoved(true); }} style={[styles.fDocBtn, { backgroundColor: '#fef2f2' }]}>
                    <Ionicons name="trash-outline" size={15} color={colors.danger} />
                  </TouchableOpacity>
                </View>
              )}

              {/* Newly picked file preview */}
              {selectedFile && (
                <View style={styles.fDocAttached}>
                  <Ionicons name="document-text" size={18} color="#10b981" />
                  <Text style={styles.fDocName} numberOfLines={1}>{selectedFile.name}</Text>
                  <TouchableOpacity onPress={() => setSelectedFile(null)} style={[styles.fDocBtn, { backgroundColor: '#fef2f2' }]}>
                    <Ionicons name="close" size={15} color={colors.danger} />
                  </TouchableOpacity>
                </View>
              )}

              {/* Upload button when no file selected or existing removed */}
              {!selectedFile && (!existingDocUrl || docRemoved) && (
                <TouchableOpacity style={styles.fUploadBox} onPress={handlePickDoc}>
                  <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
                  <Text style={styles.fUploadText}>Tap to attach a document</Text>
                  <Text style={styles.fUploadSub}>PDF, JPG, PNG, DOC — max 10 MB</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name={editing ? 'save-outline' : 'add-circle-outline'} size={18} color="#fff" />
                    <Text style={styles.saveBtnText}>{editing ? 'Save Changes' : 'Submit for Approval'}</Text>
                  </>
                )}
              </TouchableOpacity>

              <Text style={styles.approvalNote}>
                Certificates are submitted to CSO for approval before becoming active.
              </Text>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Type picker overlay */}
      <Modal visible={showTypes} transparent animationType="fade">
        <TouchableOpacity style={styles.typeBg} activeOpacity={1} onPress={() => setShowTypes(false)}>
          <View style={styles.typeSheet}>
            <Text style={styles.typeTitle}>Select Type</Text>
            {certTypes.map(t => (
              <TouchableOpacity
                key={t}
                style={[styles.typeRow, form.type === t && { backgroundColor: colors.primaryLight }]}
                onPress={() => { set('type', t); setShowTypes(false); }}
              >
                <Text style={[styles.typeRowText, form.type === t && { color: colors.primary, fontFamily: typography.fontSemiBold }]}>
                  {t.replace(/_/g, ' ')}
                </Text>
                {form.type === t && <Ionicons name="checkmark" size={16} color={colors.primary} />}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </Modal>
  );
}

// ── Main Screen ───────────────────────────────────────────────────────────────
export default function StaffCertificatesScreen() {
  const [certs, setCerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState(null);

  const fetchCerts = useCallback(async () => {
    try {
      const res = await api.get('/staff/certificates');
      const data = res.data?.data ?? res.data ?? [];
      setCerts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('Certs error:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchCerts(); }, [fetchCerts]);
  const onRefresh = () => { setRefreshing(true); fetchCerts(); };

  const openAdd  = () => { setEditing(null); setModalVisible(true); };
  const openEdit = (c) => { setEditing(c); setModalVisible(true); };

  const handleDelete = (cert) => {
    Alert.alert(
      'Delete Certificate',
      `Remove "${cert.type?.replace(/_/g, ' ')}"?\nThis requires CSO approval.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/staff/certificates/${cert.id}`);
              fetchCerts();
            } catch (err) {
              Alert.alert('Error', err.response?.data?.message || 'Failed to delete.');
            }
          },
        },
      ]
    );
  };

  if (loading) return <LoadingSpinner />;

  // pair into rows for 2-column grid
  const rows = [];
  for (let i = 0; i < certs.length; i += 2) rows.push(certs.slice(i, i + 2));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.surface} />

      {/* ── Page Header ── */}
      <View style={styles.pageHeader}>
        <View>
          <Text style={styles.pageTitle}>My Certificates</Text>
          <Text style={styles.pageSubtitle}>Manage your credentials and view training records</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>

          <TouchableOpacity style={styles.newBtn} onPress={openAdd} activeOpacity={0.85}>
            <Ionicons name="add" size={16} color="#fff" />
            <Text style={styles.newBtnText}>New Certificate</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Grid ── */}
      <ScrollView
        contentContainerStyle={styles.grid}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        {certs.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="ribbon-outline" size={40} color="#cbd5e1" />
            </View>
            <Text style={styles.emptyTitle}>No Certificates Yet</Text>
            <Text style={styles.emptySub}>
              Tap <Text style={{ color: colors.primary }}>+ New Certificate</Text> to add your first one.
            </Text>
          </View>
        ) : (
          rows.map((pair, i) => (
            <View key={i} style={styles.gridRow}>
              {pair.map(cert => (
                <CertCard key={cert.id} cert={cert} onEdit={openEdit} onDelete={handleDelete} />
              ))}
              {pair.length === 1 && <View style={{ flex: 1 }} />}
            </View>
          ))
        )}
      </ScrollView>

      {/* ── Modal ── */}
      <CertModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSuccess={fetchCerts}
        editing={editing}
      />
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },

  // Page header
  pageHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  pageTitle: { fontSize: typography.xl, fontFamily: typography.fontBold, color: colors.text },
  pageSubtitle: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2, maxWidth: 200 },
  newBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8,
  },
  newBtnText: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: '#fff' },

  // Grid
  grid: { padding: 16, paddingBottom: 48 },
  gridRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },

  // Card — clean, minimal, matches reference
  card: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1, borderColor: '#e2e8f0',
    padding: 14,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 10 },
  cardIconBox: {
    width: 30, height: 30, borderRadius: 7,
    backgroundColor: '#fef2f2',
    alignItems: 'center', justifyContent: 'center',
  },
  cardType: {
    fontSize: typography.sm, fontFamily: typography.fontBold, color: colors.text,
  },
  cardSubtitle: {
    fontSize: 9, fontFamily: typography.fontRegular,
    color: colors.textMuted, letterSpacing: 0.5, marginTop: 1,
  },
  cardDivider: { height: 1, backgroundColor: '#f1f5f9', marginBottom: 10 },
  dateRow: { flexDirection: 'row', alignItems: 'flex-start' },
  dateLabel: { fontSize: 9, fontFamily: typography.fontRegular, color: colors.textMuted, letterSpacing: 0.3 },
  dateValue: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.text, marginTop: 1 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  docText: { fontSize: 9, fontFamily: typography.fontRegular, color: colors.textMuted, flex: 1 },
  cardActions: { flexDirection: 'row', gap: 10 },

  // Empty
  empty: { alignItems: 'center', paddingTop: 80, gap: 10 },
  emptyIcon: {
    width: 72, height: 72, borderRadius: 20,
    backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  emptyTitle: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: '#64748b' },
  emptySub: { fontSize: typography.sm, fontFamily: typography.fontRegular, color: '#94a3b8', textAlign: 'center' },

  // Modal
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '90%' },
  modalPill: { width: 34, height: 4, borderRadius: 2, backgroundColor: '#e2e8f0', alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  modalHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  modalTitle: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.text },
  modalBody: { padding: 20, paddingBottom: 40 },

  // Form
  fLabel: { fontSize: 9, fontFamily: typography.fontMedium, color: '#94a3b8', letterSpacing: 0.8, marginBottom: 6, marginTop: 14 },
  fSelect: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#e2e8f0',
    borderRadius: 10, paddingHorizontal: 14, height: 48,
  },
  fSelectText: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.text },
  fInput: {
    backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#e2e8f0',
    borderRadius: 10, paddingHorizontal: 14, height: 48,
    fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.text,
  },
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: colors.primary, borderRadius: 10, height: 50, marginTop: 22,
  },
  saveBtnText: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: '#fff' },
  approvalNote: {
    fontSize: typography.xs, fontFamily: typography.fontRegular, color: '#94a3b8',
    textAlign: 'center', marginTop: 12,
  },

  // Type picker
  typeBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', paddingHorizontal: 28 },
  typeSheet: { backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden' },
  typeTitle: {
    fontSize: typography.sm, fontFamily: typography.fontBold, color: colors.text,
    paddingHorizontal: 18, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  typeRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, paddingVertical: 13,
    borderBottomWidth: 1, borderBottomColor: '#f8fafc',
  },
  typeRowText: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: '#475569' },

  // Doc on card
  docViewBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary + '12', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  docViewText: { fontSize: 9, fontFamily: typography.fontSemiBold, color: colors.primary },
  docText: { fontSize: 9, fontFamily: typography.fontRegular, color: colors.textMuted, flex: 1 },

  // Doc in modal
  fDocAttached: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#86efac', borderRadius: 10, padding: 12, marginBottom: 4 },
  fDocName: { flex: 1, fontSize: 12, fontFamily: typography.fontMedium, color: colors.text },
  fDocBtn: { width: 28, height: 28, borderRadius: 7, backgroundColor: '#e0f2fe', alignItems: 'center', justifyContent: 'center' },
  fUploadBox: { alignItems: 'center', gap: 4, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary + '55', borderRadius: 10, padding: 18, backgroundColor: colors.primary + '06' },
  fUploadText: { fontSize: 13, fontFamily: typography.fontSemiBold, color: colors.primary },
  fUploadSub: { fontSize: 10, fontFamily: typography.fontRegular, color: colors.textMuted },
});

