import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, StyleSheet, ScrollView, TouchableOpacity,
  KeyboardAvoidingView, Platform, StatusBar, Alert, ActivityIndicator, Modal, FlatList, Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { adminAPI, authAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const KIAL_DEPARTMENTS = [
  'MD Office', 'Secretarial', 'Finance', 'COO Office', 'Human Resource',
  'Land and Administration', 'Engineering', 'Security', 'Operations',
  'ARFF', 'Commercial', 'Information Technology', 'Other',
];

const KIAL_ZONES = ['A', 'D', 'Si', 'Sd', 'P', 'B', 'F', 'Ft', 'C', 'Ci', 'Cd', 'Cs', 'I', 'Os'];

// ── Simple text field ─────────────────────────────────────────────────────────
const Field = ({ label, value, onChangeText, placeholder, keyboardType = 'default', required, autoCapitalize = 'sentences' }) => (
  <View style={styles.fieldGroup}>
    <Text style={styles.label}>{label}{required && <Text style={{ color: colors.danger }}> *</Text>}</Text>
    <TextInput
      style={styles.input}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.textMuted}
      keyboardType={keyboardType}
      autoCapitalize={autoCapitalize}
      autoCorrect={false}
    />
  </View>
);

// ── Certificate row ───────────────────────────────────────────────────────────
function CertRow({ cert, idx, certTypes, onUpdate, onRemove }) {
  const [showPicker, setShowPicker] = useState({ visible: false, field: null });

  const openPicker = (field) => setShowPicker({ visible: true, field });
  const handleDate = (event, date) => {
    setShowPicker({ visible: false, field: null });
    if (event.type === 'set' && date) {
      onUpdate(idx, showPicker.field, date.toISOString().split('T')[0]);
    }
  };

  return (
    <View style={styles.certCard}>
      {/* Remove */}
      <TouchableOpacity style={styles.certRemove} onPress={() => onRemove(idx)}>
        <Ionicons name="trash-outline" size={16} color={colors.danger} />
      </TouchableOpacity>

      {/* Type chips */}
      <Text style={styles.certLabel}>CERTIFICATE TYPE *</Text>
      <View style={styles.chipWrap}>
        {certTypes.map(t => (
          <TouchableOpacity
            key={t}
            style={[styles.chip, cert.type === t && styles.chipActive]}
            onPress={() => onUpdate(idx, 'type', t)}
          >
            <Text style={[styles.chipText, cert.type === t && styles.chipTextActive]}>{t.replace(/_/g, ' ')}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={[styles.chip, cert.type === 'Other' && styles.chipActive]}
          onPress={() => onUpdate(idx, 'type', 'Other')}
        >
          <Text style={[styles.chipText, cert.type === 'Other' && styles.chipTextActive]}>Other</Text>
        </TouchableOpacity>
      </View>

      {cert.type === 'Other' && (
        <TextInput
          style={[styles.input, { marginTop: 8 }]}
          value={cert.customType}
          onChangeText={v => onUpdate(idx, 'customType', v)}
          placeholder="Specify certificate type"
          placeholderTextColor={colors.textMuted}
        />
      )}

      {/* Dates */}
      <View style={styles.dateRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.certLabel}>VALID FROM</Text>
          <TouchableOpacity style={styles.datePill} onPress={() => openPicker('validFrom')}>
            <Ionicons name="calendar-outline" size={14} color={colors.textMuted} />
            <Text style={{ fontSize: 13, color: cert.validFrom ? colors.text : colors.textMuted, marginLeft: 6 }}>
              {cert.validFrom || 'Select date'}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.certLabel}>VALID TO *</Text>
          <TouchableOpacity style={styles.datePill} onPress={() => openPicker('validTo')}>
            <Ionicons name="calendar-outline" size={14} color={colors.textMuted} />
            <Text style={{ fontSize: 13, color: cert.validTo ? colors.text : colors.textMuted, marginLeft: 6 }}>
              {cert.validTo || 'Select date'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {showPicker.visible && (
        <DateTimePicker
          value={cert[showPicker.field] ? new Date(cert[showPicker.field]) : new Date()}
          mode="date"
          display="default"
          onChange={handleDate}
        />
      )}
    </View>
  );
}

// ── Main Screen ───────────────────────────────────────────────────────────────
export default function AddStaffScreen({ route, navigation }) {
  const { logout } = useAuth();
  const params = route.params || {};

  const [form, setForm] = useState({
    fullName: '',
    designation: '',
    department: '',
    customDepartment: '',
    empCode: '',
    aadhaarNumber: '',
    aepNumber: '',
    terminals: '',
    phoneNumber: '',
    email: '',
    airportsGiven: '',
    zones: [],
    isKialStaff: params.entityId ? false : true,
    entityId: params.entityId || null,
  });

  const [entities, setEntities] = useState([]);
  const [selectedEntityName, setSelectedEntityName] = useState(params.entityName || 'Select Entity');
  const [showEntityModal, setShowEntityModal] = useState(false);
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [certTypes, setCertTypes] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetchingEntities, setFetchingEntities] = useState(false);

  // Fetch certificate types based on isKialStaff + department
  useEffect(() => {
    const applicableTo = form.isKialStaff ? 'KIAL' : 'ENTITY';
    const params = { applicableTo };
    if (form.isKialStaff && form.department && form.department !== 'Other') {
      params.department = form.department;
    }
    authAPI.getPublicCertificateTypes(params)
      .then(res => setCertTypes((res.data?.data || []).map(t => t.name)))
      .catch(() => {});
  }, [form.isKialStaff, form.department]);

  // Fetch entities list for entity selector
  useEffect(() => {
    if (!form.isKialStaff) {
      setFetchingEntities(true);
      adminAPI.getAllEntities()
        .then(res => setEntities(res.data?.data || []))
        .catch(() => {})
        .finally(() => setFetchingEntities(false));
    }
  }, [form.isKialStaff]);

  const update = (field, val) => setForm(prev => ({ ...prev, [field]: val }));
  const toggleZone = (zone) => {
    update('zones', form.zones.includes(zone)
      ? form.zones.filter(z => z !== zone)
      : [...form.zones, zone]);
  };

  const addCert = () => setCertificates(prev => [
    ...prev,
    { id: Date.now(), type: certTypes[0] || '', customType: '', validFrom: '', validTo: '' },
  ]);
  const updateCert = (idx, field, val) =>
    setCertificates(prev => prev.map((c, i) => i === idx ? { ...c, [field]: val } : c));
  const removeCert = (idx) =>
    setCertificates(prev => prev.filter((_, i) => i !== idx));

  const handleSubmit = async () => {
    if (!form.fullName.trim()) {
      Alert.alert('Required', 'Full name is required.');
      return;
    }
    if (!form.isKialStaff && !form.entityId) {
      Alert.alert('Required', 'Please select an entity for external staff.');
      return;
    }

    setLoading(true);
    try {
      const payload = { ...form };
      if (payload.department === 'Other') payload.department = payload.customDepartment;
      delete payload.customDepartment;
      if (!payload.entityId) delete payload.entityId;

      const res = await adminAPI.createStaff(payload);
      const newStaffId = res.data?.data?.id;

      // Create certificates alongside
      for (const cert of certificates) {
        if (!cert.validTo) continue;
        const certType = cert.type === 'Other' ? cert.customType : cert.type;
        if (!certType) continue;
        await adminAPI.createStaffCertificate({
          staffId: newStaffId,
          type: certType,
          validFrom: cert.validFrom || null,
          validTo: cert.validTo,
        });
      }

      Alert.alert('Success', 'Staff member created successfully.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to create staff.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={colors.primary} />

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.white} />
          </TouchableOpacity>
          <View>
            <Text style={styles.headerTitle}>Add New Staff</Text>
            <Text style={styles.headerSub}>Fill in details below</Text>
          </View>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >

          {/* ── Staff Type Toggle ── */}
          <Text style={styles.sectionLabel}>Staff Type</Text>
          <View style={styles.toggleRow}>
            <View>
              <Text style={styles.toggleLabel}>KIAL Internal Staff</Text>
              <Text style={styles.toggleSub}>Toggle off for external entity staff</Text>
            </View>
            <Switch
              value={form.isKialStaff}
              onValueChange={val => { update('isKialStaff', val); update('entityId', null); setSelectedEntityName('Select Entity'); }}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          {/* Entity selector (only for external staff) */}
          {!form.isKialStaff && (
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Entity <Text style={{ color: colors.danger }}>*</Text></Text>
              <TouchableOpacity style={styles.selector} onPress={() => setShowEntityModal(true)}>
                <Text style={[styles.selectorText, !form.entityId && { color: colors.textMuted }]}>
                  {selectedEntityName}
                </Text>
                <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          )}

          {/* ── Personal Details ── */}
          <Text style={styles.sectionLabel}>Personal Details</Text>
          <Field label="Full Name"      value={form.fullName}      onChangeText={v => update('fullName', v)}      placeholder="e.g. John Doe"         required />
          <Field label="Designation"    value={form.designation}   onChangeText={v => update('designation', v)}   placeholder="e.g. Security Officer" />
          <Field label="Email (login)"  value={form.email}         onChangeText={v => update('email', v)}         placeholder="staff@example.com"     keyboardType="email-address" autoCapitalize="none" />
          <Field label="Phone Number"   value={form.phoneNumber}   onChangeText={v => update('phoneNumber', v)}   placeholder="+91 9876543210"         keyboardType="phone-pad" />

          {/* ── Employment Details ── */}
          <Text style={styles.sectionLabel}>Employment Details</Text>
          <Field label="Employee Code"  value={form.empCode}       onChangeText={v => update('empCode', v)}       placeholder="KIAL-001" />
          <Field label="Aadhaar Number" value={form.aadhaarNumber} onChangeText={v => update('aadhaarNumber', v)} placeholder="XXXX XXXX XXXX"         keyboardType="numeric" />
          <Field label="AEP Number"     value={form.aepNumber}     onChangeText={v => update('aepNumber', v)}     placeholder="AEP-001" />
          <Field label="Terminals"      value={form.terminals}     onChangeText={v => update('terminals', v)}     placeholder="e.g. T1, T2" />
          <Field label="Airports Given" value={form.airportsGiven} onChangeText={v => update('airportsGiven', v)} placeholder="e.g. KANNUR" />

          {/* Department (dropdown for KIAL staff) */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Department</Text>
            <TouchableOpacity style={styles.selector} onPress={() => setShowDeptModal(true)}>
              <Text style={[styles.selectorText, !form.department && { color: colors.textMuted }]}>
                {form.department || 'Select Department'}
              </Text>
              <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          {form.department === 'Other' && (
            <Field
              label="Custom Department"
              value={form.customDepartment}
              onChangeText={v => update('customDepartment', v)}
              placeholder="Specify department"
            />
          )}

          {/* ── Zones ── */}
          <Text style={styles.sectionLabel}>Areas / Zones</Text>
          <View style={styles.zonesWrap}>
            {KIAL_ZONES.map(zone => (
              <TouchableOpacity
                key={zone}
                style={[styles.zonePill, form.zones.includes(zone) && styles.zonePillActive]}
                onPress={() => toggleZone(zone)}
              >
                <Text style={[styles.zoneText, form.zones.includes(zone) && styles.zoneTextActive]}>{zone}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ── Certificates ── */}
          <View style={styles.certHeader}>
            <Text style={styles.sectionLabel}>Certificates</Text>
            <TouchableOpacity style={styles.addCertBtn} onPress={addCert}>
              <Ionicons name="add" size={16} color="#fff" />
              <Text style={styles.addCertText}>Add</Text>
            </TouchableOpacity>
          </View>

          {certificates.length === 0 ? (
            <TouchableOpacity style={styles.emptyCertBox} onPress={addCert}>
              <Ionicons name="ribbon-outline" size={28} color={colors.textMuted} />
              <Text style={styles.emptyCertText}>No certificates added</Text>
              <Text style={styles.emptyCertAction}>Tap to add a certificate</Text>
            </TouchableOpacity>
          ) : (
            certificates.map((cert, idx) => (
              <CertRow
                key={cert.id}
                cert={cert}
                idx={idx}
                certTypes={certTypes}
                onUpdate={updateCert}
                onRemove={removeCert}
              />
            ))
          )}

          {/* Submit */}
          <TouchableOpacity
            style={[styles.submitBtn, loading && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons name="person-add-outline" size={20} color={colors.white} />
                <Text style={styles.submitBtnText}>Create Staff Member</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Entity picker modal */}
      <Modal visible={showEntityModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Entity</Text>
              <TouchableOpacity onPress={() => setShowEntityModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            {fetchingEntities ? (
              <ActivityIndicator color={colors.primary} style={{ margin: 20 }} />
            ) : (
              <FlatList
                data={entities}
                keyExtractor={item => item.id.toString()}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.entityItem}
                    onPress={() => { update('entityId', item.id); setSelectedEntityName(item.name); setShowEntityModal(false); }}
                  >
                    <Text style={styles.entityItemText}>{item.name}</Text>
                    {form.entityId === item.id && <Ionicons name="checkmark" size={18} color={colors.primary} />}
                  </TouchableOpacity>
                )}
                contentContainerStyle={{ padding: 10 }}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* Department picker modal */}
      <Modal visible={showDeptModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Department</Text>
              <TouchableOpacity onPress={() => setShowDeptModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={KIAL_DEPARTMENTS}
              keyExtractor={item => item}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.entityItem}
                  onPress={() => { update('department', item); setShowDeptModal(false); }}
                >
                  <Text style={styles.entityItemText}>{item}</Text>
                  {form.department === item && <Ionicons name="checkmark" size={18} color={colors.primary} />}
                </TouchableOpacity>
              )}
              contentContainerStyle={{ padding: 10 }}
            />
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
  headerSub: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: 'rgba(255,255,255,0.7)', marginTop: 1 },
  logoutBtn: { padding: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)' },

  scroll: { flex: 1, backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  content: { padding: 24, paddingBottom: 48 },

  sectionLabel: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1, marginTop: 24, marginBottom: 12 },

  fieldGroup: { marginBottom: 16 },
  label: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.textSecondary, marginBottom: 8 },
  input: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, height: 50, fontSize: typography.base, fontFamily: typography.fontRegular, color: colors.text },

  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface, padding: 16, borderRadius: 14, marginBottom: 16, borderWidth: 1, borderColor: colors.border },
  toggleLabel: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: colors.text },
  toggleSub: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textSecondary, marginTop: 2 },

  selector: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, height: 50 },
  selectorText: { fontSize: typography.base, fontFamily: typography.fontRegular, color: colors.text },

  zonesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 8 },
  zonePill: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  zonePillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  zoneText: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.textSecondary },
  zoneTextActive: { color: colors.white },

  // Cert section
  certHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 12 },
  addCertBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  addCertText: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: '#fff' },
  emptyCertBox: { alignItems: 'center', padding: 28, borderRadius: 14, borderStyle: 'dashed', borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: 20 },
  emptyCertText: { fontSize: typography.sm, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 8 },
  emptyCertAction: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.primary, marginTop: 4 },

  certCard: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, marginBottom: 14, borderWidth: 1.5, borderColor: colors.border },
  certRemove: { alignSelf: 'flex-end', marginBottom: 8 },
  certLabel: { fontSize: 9, fontFamily: typography.fontBold, color: colors.textMuted, letterSpacing: 1, marginBottom: 8, marginTop: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 10, fontFamily: typography.fontMedium, color: '#64748b' },
  chipTextActive: { color: '#fff' },
  dateRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  datePill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, height: 44, marginTop: 4 },

  submitBtn: { backgroundColor: colors.primary, borderRadius: 14, height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 32, elevation: 5, shadowColor: colors.primary, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  submitBtnText: { fontSize: typography.md, fontFamily: typography.fontSemiBold, color: colors.white },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  modalTitle: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.text },
  entityItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  entityItemText: { fontSize: typography.base, fontFamily: typography.fontMedium, color: colors.text },
});
