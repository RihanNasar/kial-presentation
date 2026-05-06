import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Modal, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { adminAPI } from '../../services/api';

// ── tiny date pill ──────────────────────────────────────────────────────────
const DatePill = ({ label, value, onPress }) => (
  <View style={styles.fieldGroup}>
    <Text style={styles.label}>{label}</Text>
    <TouchableOpacity style={styles.inputLike} onPress={onPress}>
      <Text style={[styles.inputText, !value && { color: colors.textMuted }]}>
        {value || 'Select date'}
      </Text>
      <Ionicons name="calendar-outline" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  </View>
);

export default function AddCertificateScreen({ route, navigation }) {
  const { ownerType, ownerId, ownerName } = route.params;

  const [form, setForm] = useState({ type: '', validFrom: '', validTo: '', docUrl: '' });
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [typesLoading, setTypesLoading] = useState(true);
  const [typeModal, setTypeModal] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState({ visible: false, field: null });
  const [docUploading, setDocUploading] = useState(false);
  const [docName, setDocName] = useState('');

  useEffect(() => { fetchTypes(); }, []);

  const fetchTypes = async () => {
    try {
      const applicableTo = ownerType === 'entity' ? 'ENTITY' : 'KIAL';
      const res = await adminAPI.getCertificateTypes({ applicableTo });
      setTypes(res.data.data || []);
    } catch { /* silent */ } finally {
      setTypesLoading(false);
    }
  };

  // ── file picker + upload ──
  const handlePickDoc = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*', 'application/msword',
               'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      setDocUploading(true);
      setDocName(asset.name);

      const fd = new FormData();
      fd.append('file', {
        uri: asset.uri,
        name: asset.name,
        type: asset.mimeType || 'application/octet-stream',
      });

      const res = await adminAPI.uploadDocument(fd);
      const url = res.data?.data?.url;
      if (url) {
        setForm(p => ({ ...p, docUrl: url }));
      } else {
        Alert.alert('Upload failed', 'No URL returned from server.');
        setDocName('');
      }
    } catch (err) {
      Alert.alert('Upload error', err.response?.data?.message || err.message || 'Failed to upload.');
      setDocName('');
    } finally {
      setDocUploading(false);
    }
  };

  const handleRemoveDoc = () => {
    setForm(p => ({ ...p, docUrl: '' }));
    setDocName('');
  };

  const handleViewDoc = () => {
    if (!form.docUrl) return;
    // Build full URL using the backend base
    const base = 'http://192.168.1.2:5000'; // same host as API
    const fullUrl = form.docUrl.startsWith('http') ? form.docUrl : `${base}${form.docUrl}`;
    Linking.openURL(fullUrl).catch(() => Alert.alert('Cannot open', 'Unable to open document.'));
  };

  // ── submit ──
  const handleSubmit = async () => {
    if (!form.type || !form.validTo) {
      Alert.alert('Required', 'Please select a type and expiry date.');
      return;
    }
    setLoading(true);
    try {
      const payload = {
        ...form,
        [ownerType === 'entity' ? 'entityId' : 'staffId']: ownerId,
      };
      if (ownerType === 'entity') {
        await adminAPI.createEntityCertificate(payload);
      } else {
        await adminAPI.createStaffCertificate(payload);
      }
      Alert.alert('Success', 'Certificate added successfully.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to add certificate.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.white} />
        </TouchableOpacity>
        <View>
          <Text style={styles.headerTitle}>Add Certificate</Text>
          <Text style={styles.headerSub}>{ownerName}</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionLabel}>Certificate Details</Text>

          {/* Type selector */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Certificate Type <Text style={{ color: colors.danger }}>*</Text></Text>
            <TouchableOpacity style={styles.inputLike} onPress={() => setTypeModal(true)}>
              <Text style={[styles.inputText, !form.type && { color: colors.textMuted }]}>
                {form.type || 'Select type...'}
              </Text>
              <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Dates */}
          <DatePill label="Valid From"         value={form.validFrom} onPress={() => setShowDatePicker({ visible: true, field: 'validFrom' })} />
          <DatePill label="Valid To / Expiry *" value={form.validTo}   onPress={() => setShowDatePicker({ visible: true, field: 'validTo'   })} />

          {showDatePicker.visible && (
            <DateTimePicker
              value={form[showDatePicker.field] ? new Date(form[showDatePicker.field]) : new Date()}
              mode="date"
              display="default"
              onChange={(event, date) => {
                setShowDatePicker({ visible: false, field: null });
                if (event.type === 'set' && date) {
                  setForm(p => ({ ...p, [showDatePicker.field]: date.toISOString().split('T')[0] }));
                }
              }}
            />
          )}

          {/* Document upload */}
          <Text style={styles.sectionLabel}>Supporting Document</Text>
          {form.docUrl ? (
            <View style={styles.docAttached}>
              <View style={styles.docAttachedLeft}>
                <View style={styles.docIconCircle}>
                  <Ionicons name="document-text" size={22} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.docAttachedName} numberOfLines={1}>{docName || 'Document'}</Text>
                  <Text style={styles.docAttachedSub}>Uploaded successfully</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity style={styles.docActionBtn} onPress={handleViewDoc}>
                  <Ionicons name="eye-outline" size={18} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity style={[styles.docActionBtn, { backgroundColor: '#fef2f2' }]} onPress={handleRemoveDoc}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity style={styles.uploadBox} onPress={handlePickDoc} disabled={docUploading}>
              {docUploading ? (
                <>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={styles.uploadBoxText}>Uploading…</Text>
                </>
              ) : (
                <>
                  <View style={styles.uploadIconCircle}>
                    <Ionicons name="cloud-upload-outline" size={28} color={colors.primary} />
                  </View>
                  <Text style={styles.uploadBoxText}>Tap to attach a document</Text>
                  <Text style={styles.uploadBoxSub}>PDF, JPG, PNG, DOC — max 10 MB</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.submitBtn, loading && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={loading || docUploading}
          >
            {loading
              ? <ActivityIndicator color={colors.white} />
              : (
                <>
                  <Ionicons name="add-circle-outline" size={22} color={colors.white} />
                  <Text style={styles.submitBtnText}>Add Certificate</Text>
                </>
              )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Type picker modal */}
      <Modal visible={typeModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Type</Text>
              <TouchableOpacity onPress={() => setTypeModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {typesLoading ? (
                <ActivityIndicator color={colors.primary} style={{ margin: 20 }} />
              ) : types.length > 0 ? types.map(t => (
                <TouchableOpacity
                  key={t.id}
                  style={styles.typeItem}
                  onPress={() => { setForm(p => ({ ...p, type: t.name })); setTypeModal(false); }}
                >
                  <Text style={styles.typeItemText}>{t.name}</Text>
                  {form.type === t.name && <Ionicons name="checkmark" size={20} color={colors.primary} />}
                </TouchableOpacity>
              )) : (
                <Text style={{ textAlign: 'center', margin: 20, color: colors.textMuted }}>No types configured</Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: colors.primary },
  backBtn: { padding: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)' },
  headerTitle: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.white },
  headerSub: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: 'rgba(255,255,255,0.7)' },
  scroll: { flex: 1, backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  content: { padding: 24, paddingBottom: 48 },
  sectionLabel: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 16, marginTop: 8 },
  fieldGroup: { marginBottom: 18 },
  label: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.textSecondary, marginBottom: 8 },
  inputLike: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inputText: { fontSize: typography.base, fontFamily: typography.fontRegular, color: colors.text },

  // Upload
  uploadBox: { alignItems: 'center', paddingVertical: 32, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.primary + '60', backgroundColor: colors.primary + '08', marginBottom: 24, gap: 8 },
  uploadIconCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary + '15', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  uploadBoxText: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: colors.primary },
  uploadBoxSub: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted },

  docAttached: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f0fdf4', borderWidth: 1.5, borderColor: '#86efac', borderRadius: 14, padding: 14, marginBottom: 24 },
  docAttachedLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  docIconCircle: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primary + '15', alignItems: 'center', justifyContent: 'center' },
  docAttachedName: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.text },
  docAttachedSub: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: '#16a34a', marginTop: 2 },
  docActionBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#e0f2fe', alignItems: 'center', justifyContent: 'center' },

  submitBtn: { backgroundColor: colors.primary, borderRadius: 14, height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 8, elevation: 4, shadowColor: colors.primary, shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  submitBtnText: { fontSize: typography.md, fontFamily: typography.fontSemiBold, color: colors.white },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, minHeight: '40%', maxHeight: '80%', paddingBottom: 30 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 24, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.text },
  typeItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: colors.border },
  typeItemText: { fontSize: typography.base, fontFamily: typography.fontMedium, color: colors.textSecondary },
});
