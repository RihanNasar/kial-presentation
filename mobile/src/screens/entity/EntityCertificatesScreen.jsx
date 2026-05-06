import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, FlatList, StyleSheet, RefreshControl,
  StatusBar, TextInput, TouchableOpacity, Dimensions,
  Modal, ScrollView, ActivityIndicator, Alert,
  KeyboardAvoidingView, Platform
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import { entityAPI, authAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const fmt = (d) => {
  if (!d) return 'N/A';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const daysLeft = (v) => {
  if (!v) return null;
  return Math.ceil((new Date(v) - new Date()) / 86400000);
};

const Badge = ({ status, validTo }) => {
  const d = daysLeft(validTo);
  let bg, color, label;
  if (status === 'PENDING')       { bg = '#FEF3C7'; color = '#92400E'; label = 'PENDING'; }
  else if (status === 'REJECTED') { bg = '#FEE2E2'; color = '#991B1B'; label = 'REJECTED'; }
  else if (d !== null && d < 0)   { bg = '#FEE2E2'; color = '#991B1B'; label = 'EXPIRED'; }
  else if (d !== null && d <= 30) { bg = '#FEF3C7'; color = '#92400E'; label = 'EXPIRING'; }
  else                            { bg = '#D1FAE5'; color = '#065F46'; label = 'VALID'; }
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5, alignSelf: 'flex-start' }}>
      <Text style={{ fontSize: 9, fontFamily: typography.fontBold, color, letterSpacing: 0.5 }}>{label}</Text>
    </View>
  );
};

export default function EntityCertificatesScreen() {
  const { user } = useAuth();
  const [certificates, setCertificates] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Modal & Form State
  const [modalVisible, setModalVisible] = useState(false);
  const [staff, setStaff] = useState([]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    type: '',
    validFrom: '',
    validTo: '',
    file: null
  });
  const [showDatePicker, setShowDatePicker] = useState({ visible: false, mode: 'date', field: null });
  const [certTypes, setCertTypes] = useState([]);

  const fetchCertTypes = useCallback(async () => {
    try {
      const res = await authAPI.getPublicCertificateTypes({ applicableTo: 'ENTITY' });
      const types = res.data?.data || [];
      setCertTypes(types.map(t => t.name));
    } catch (err) {
      console.warn('Failed to load cert types', err.message);
    }
  }, []);



  const fetchCerts = useCallback(async () => {
    try {
      const res = await entityAPI.getEntityCertificates();
      const data = res.data?.data ?? res.data?.certificates ?? res.data ?? [];
      setCertificates(Array.isArray(data) ? data : []);
      setFiltered(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.entityId]);

  useEffect(() => { 
    fetchCerts(); 
    fetchCertTypes();
  }, [fetchCerts, fetchCertTypes]);

  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*', 'application/msword'],
      });
      if (!result.canceled) {
        setForm({ ...form, file: result.assets[0] });
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to pick document');
    }
  };

  const handleSave = async () => {
    if (!form.type || !form.validTo) {
      Alert.alert('Error', 'Please fill all required fields (Type, Valid To)');
      return;
    }

    setSaving(true);
    try {
      const formData = new FormData();
      formData.append('type', form.type);
      if (form.validFrom) formData.append('validFrom', form.validFrom);
      formData.append('validTo', form.validTo);
      
      if (form.file) {
        formData.append('document', {
          uri: form.file.uri,
          name: form.file.name,
          type: form.file.mimeType || 'application/octet-stream',
        });
      }

      await entityAPI.createEntityCertificate(formData);

      Alert.alert('Submitted', 'Certificate request submitted for CSO approval.');
      setModalVisible(false);
      setForm({ type: '', validFrom: '', validTo: '', file: null });
      fetchCerts();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to upload certificate');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const q = search.toLowerCase();
    setFiltered(certificates.filter(c =>
      c.type?.toLowerCase().includes(q) ||
      c.certificateType?.name?.toLowerCase().includes(q) ||
      c.staff?.name?.toLowerCase().includes(q) ||
      c.staff?.fullName?.toLowerCase().includes(q)
    ));
  }, [search, certificates]);

  const onRefresh = () => { setRefreshing(true); fetchCerts(); };

  const validCount   = certificates.filter(c => c.status === 'APPROVED' && daysLeft(c.validTo) > 0).length;
  const expiredCount = certificates.filter(c => c.status === 'APPROVED' && daysLeft(c.validTo) <= 0).length;
  const pendingCount = certificates.filter(c => c.status === 'PENDING').length;

  if (loading) return <LoadingSpinner />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />

      {/* Header */}
      <View style={styles.pageHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.pageTitle}>Entity Certificates</Text>
          <Text style={styles.pageSubtitle}>All certificates belonging to your entity</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => setModalVisible(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.addBtnText}>Add Certificate</Text>
          </TouchableOpacity>

        </View>
      </View>

      {/* Summary strip */}
      <View style={styles.summaryStrip}>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryNum, { color: colors.success }]}>{validCount}</Text>
          <Text style={styles.summaryLabel}>Valid</Text>
        </View>
        <View style={styles.summaryDiv} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryNum, { color: '#d97706' }]}>{pendingCount}</Text>
          <Text style={styles.summaryLabel}>Pending</Text>
        </View>
        <View style={styles.summaryDiv} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryNum, { color: colors.danger }]}>{expiredCount}</Text>
          <Text style={styles.summaryLabel}>Expired</Text>
        </View>
        <View style={styles.summaryDiv} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryNum}>{certificates.length}</Text>
          <Text style={styles.summaryLabel}>Total</Text>
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <Ionicons name="search-outline" size={16} color={colors.textMuted} style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search by type or staff name..."
          placeholderTextColor={colors.textMuted}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* List */}
      <FlatList
        data={filtered}
        keyExtractor={item => item.id?.toString()}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        ListEmptyComponent={<EmptyState icon="ribbon-outline" title="No certificates found" />}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardIcon}>
              <Ionicons name="document-text-outline" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={styles.certType} numberOfLines={1}>
                  {item.type?.replace(/_/g, ' ') || item.certificateType?.name || 'Certificate'}
                </Text>
                <Badge status={item.status} validTo={item.validTo} />
              </View>

              <View style={styles.datesRow}>
                <Text style={styles.dateText}>
                  <Ionicons name="calendar-outline" size={10} color={colors.textMuted} />{' '}
                  {fmt(item.validFrom)} → {fmt(item.validTo)}
                </Text>
              </View>
            </View>
          </View>
        )}
      />

      {/* Upload Certificate Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalSheet}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Upload Certificate</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 20 }}>


              <Text style={styles.fieldLabel}>CERTIFICATE TYPE *</Text>
              <View style={styles.typeGrid}>
                {certTypes.map(t => (
                  <TouchableOpacity 
                    key={t} 
                    style={[styles.typeChip, form.type === t && styles.typeChipActive]}
                    onPress={() => setForm({ ...form, type: t })}
                  >
                    <Text style={[styles.typeChipText, form.type === t && styles.typeChipTextActive]}>
                      {t.replace(/_/g, ' ')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>VALID FROM</Text>
                  <TouchableOpacity onPress={() => setShowDatePicker({ visible: true, mode: 'date', field: 'validFrom' })} style={styles.input}>
                    <Text style={{ color: form.validFrom ? colors.text : colors.textMuted, fontSize: 14 }}>{form.validFrom || 'YYYY-MM-DD'}</Text>
                  </TouchableOpacity>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>VALID TO *</Text>
                  <TouchableOpacity onPress={() => setShowDatePicker({ visible: true, mode: 'date', field: 'validTo' })} style={styles.input}>
                    <Text style={{ color: form.validTo ? colors.text : colors.textMuted, fontSize: 14 }}>{form.validTo || 'YYYY-MM-DD'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              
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

              <Text style={styles.fieldLabel}>DOCUMENT ATTACHMENT</Text>
              <View style={styles.filePicker}>
                <TouchableOpacity style={styles.chooseFileBtn} onPress={pickDocument}>
                  <Text style={styles.chooseFileText}>Choose file</Text>
                </TouchableOpacity>
                <Text style={styles.fileName} numberOfLines={1}>
                  {form.file ? form.file.name : 'No file chosen'}
                </Text>
              </View>
              <Text style={styles.fileNote}>Maximum file size: 10MB. Allowed: PDF, Images, Word.</Text>

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setModalVisible(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving}>
                  {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Save Certificate</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  pageHeader: {
    backgroundColor: '#fff',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  pageTitle: { fontSize: typography.xl, fontFamily: typography.fontBold, color: colors.text },
  pageSubtitle: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },
  
  addBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#ef4444', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8
  },
  addBtnText: { fontSize: 11, fontFamily: typography.fontBold, color: '#fff' },

  exportIconBtn: {
    width: 38, height: 38, borderRadius: 10,
    backgroundColor: '#10b981',
    alignItems: 'center', justifyContent: 'center',
  },

  summaryStrip: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around',
    backgroundColor: '#fff',
    paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  summaryItem: { alignItems: 'center', gap: 2 },
  summaryNum: { fontSize: 16, fontFamily: typography.fontBold, color: colors.text },
  summaryLabel: { fontSize: 10, fontFamily: typography.fontRegular, color: '#94a3b8' },
  summaryDiv: { width: 1, height: 28, backgroundColor: '#f1f5f9' },

  searchWrap: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff',
    marginHorizontal: 16, marginVertical: 12,
    borderRadius: 10, borderWidth: 1, borderColor: '#f1f5f9',
    paddingHorizontal: 12, height: 44,
  },
  searchInput: { flex: 1, fontSize: 13, fontFamily: typography.fontRegular, color: colors.text },

  list: { paddingHorizontal: 16, paddingBottom: 40 },
  card: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    backgroundColor: '#fff', borderRadius: 12, padding: 14,
    borderWidth: 1, borderColor: '#f1f5f9',
  },
  cardIcon: {
    width: 36, height: 36, borderRadius: 9,
    backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center',
  },
  certType: { fontSize: 14, fontFamily: typography.fontSemiBold, color: colors.text, flex: 1 },
  staffName: { fontSize: 12, fontFamily: typography.fontRegular, color: '#64748b', marginBottom: 3 },
  datesRow: { flexDirection: 'row' },
  dateText: { fontSize: 10, fontFamily: typography.fontRegular, color: '#94a3b8' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalSheet: { backgroundColor: '#fff', borderRadius: 20, maxHeight: '90%', overflow: 'hidden' },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalTitle: { fontSize: 18, fontFamily: typography.fontBold, color: colors.text },
  fieldLabel: { fontSize: 10, fontFamily: typography.fontBold, color: '#94a3b8', letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 12, fontSize: 14 },
  
  pickerWrap: { marginBottom: 4 },
  staffChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  staffChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  staffChipText: { fontSize: 11, fontFamily: typography.fontMedium, color: '#64748b' },
  staffChipTextActive: { color: '#fff' },

  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  typeChipActive: { backgroundColor: '#ef4444', borderColor: '#ef4444' },
  typeChipText: { fontSize: 10, fontFamily: typography.fontMedium, color: '#64748b' },
  typeChipTextActive: { color: '#fff' },

  filePicker: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 8 },
  chooseFileBtn: { backgroundColor: '#fee2e2', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  chooseFileText: { fontSize: 11, fontFamily: typography.fontBold, color: '#ef4444' },
  fileName: { flex: 1, fontSize: 11, color: '#64748b' },
  fileNote: { fontSize: 9, color: '#94a3b8', marginTop: 4 },

  modalActions: { flexDirection: 'row', gap: 12, marginTop: 24, marginBottom: 20 },
  cancelBtn: { flex: 1, backgroundColor: '#f1f5f9', padding: 14, borderRadius: 10, alignItems: 'center' },
  cancelBtnText: { fontSize: 14, fontFamily: typography.fontBold, color: '#64748b' },
  saveBtn: { flex: 1, backgroundColor: '#ef4444', padding: 14, borderRadius: 10, alignItems: 'center' },
  saveBtnText: { fontSize: 14, fontFamily: typography.fontBold, color: '#fff' },
});
