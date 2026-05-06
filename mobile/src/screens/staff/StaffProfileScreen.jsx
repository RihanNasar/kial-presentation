import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  RefreshControl, StatusBar, TextInput, Alert, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import LoadingSpinner from '../../components/LoadingSpinner';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const fmt = (d) => {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// ─── Info Row (read-only) ─────────────────────────────────────────────────────
const InfoRow = ({ icon, label, value }) => (
  <View style={styles.infoRow}>
    <Ionicons name={icon} size={15} color={colors.textMuted} style={{ marginTop: 1 }} />
    <View style={{ flex: 1, marginLeft: 8 }}>
      <Text style={styles.infoRowLabel}>{label}</Text>
      <Text style={styles.infoRowValue}>{value || '—'}</Text>
    </View>
  </View>
);

// ─── Form Field ───────────────────────────────────────────────────────────────
const FormField = ({ label, icon, value, onChangeText, editable = true }) => (
  <View style={styles.formField}>
    <Text style={styles.formLabel}>{label}</Text>
    <View style={[styles.formInputWrap, !editable && { backgroundColor: colors.surfaceAlt }]}>
      <Ionicons name={icon} size={16} color={colors.textMuted} style={{ marginRight: 8 }} />
      <TextInput
        style={styles.formInput}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        placeholderTextColor={colors.textMuted}
      />
    </View>
  </View>
);

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function StaffProfileScreen() {
  const { user, logout } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Editable fields
  const [fullName, setFullName] = useState('');
  const [designation, setDesignation] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');

  const fetchProfile = useCallback(async () => {
    try {
      const res = await api.get('/staff/profile');
      const data = res.data?.data ?? res.data;
      setProfile(data);
      setFullName(data?.fullName || '');
      setDesignation(data?.designation || '');
      setAadhaarNumber(data?.aadhaarNumber || '');
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchProfile(); }, [fetchProfile]);
  const onRefresh = () => { setRefreshing(true); fetchProfile(); };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.put('/staff/profile', { fullName, designation, aadhaarNumber });
      Alert.alert('Submitted', 'Your profile update has been submitted for CSO approval.');
      fetchProfile();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner />;

  const p = profile || {};
  const aepCert = p.certificates?.find(c => c.type === 'AEP' && c.status === 'APPROVED');

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />

      {/* ── Top Nav Bar ── */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.topBarTitle}>Dashboard</Text>
        </View>
        <TouchableOpacity style={styles.signOutBtn} onPress={logout} activeOpacity={0.8}>
          <Ionicons name="log-out-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.signOutText}>Sign out</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Page title */}
        <View style={styles.pageHead}>
          <Text style={styles.pageTitle}>My Profile</Text>
          <Text style={styles.pageSubtitle}>View and manage your personal information</Text>
        </View>

        {/* ── Profile Identity Card ── */}
        <View style={styles.identityCard}>
          {/* Avatar */}
          <View style={styles.avatarWrap}>
            <Ionicons name="person-outline" size={40} color={colors.textMuted} />
          </View>
          <Text style={styles.identityName}>{p.fullName || user?.fullName || 'Staff Member'}</Text>
          <Text style={styles.identityDesig}>{p.designation?.toUpperCase() || 'STAFF MEMBER'}</Text>

          <View style={styles.identityDivider} />

          {/* Key info rows */}
          <InfoRow icon="business-outline" label="ENTITY" value={p.isKialStaff ? 'KIAL Staff' : p.entity?.name} />
          <InfoRow icon="document-text-outline" label="AEP NUMBER" value={p.aepNumber} />
          <InfoRow icon="mail-outline" label="EMAIL ACCOUNT" value={p.user?.email} />
        </View>

        {/* ── AEP Validity Card ── */}
        {aepCert && (
          <View style={styles.aepCard}>
            <View style={styles.aepCardHeader}>
              <Ionicons name="calendar-outline" size={16} color="#a5b4fc" />
              <Text style={styles.aepCardTitle}>AEP Validity</Text>
            </View>
            <View style={styles.aepCardRow}>
              <View>
                <Text style={styles.aepCardLabel}>VALID FROM</Text>
                <Text style={styles.aepCardValue}>{fmt(aepCert.validFrom)}</Text>
              </View>
              <View>
                <Text style={styles.aepCardLabel}>VALID TO</Text>
                <Text style={styles.aepCardValue}>{fmt(aepCert.validTo)}</Text>
              </View>
            </View>
          </View>
        )}

        {/* ── Personal Information (Editable) ── */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionCardHead}>
            <View style={styles.sectionCardIcon}>
              <Ionicons name="person-circle-outline" size={20} color={colors.primary} />
            </View>
            <View>
              <Text style={styles.sectionCardTitle}>Personal Information</Text>
              <Text style={styles.sectionCardSub}>Keep your details up to date</Text>
            </View>
          </View>

          <View style={styles.sectionCardBody}>
            <View style={styles.formRow}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="FULL NAME"
                  icon="person-outline"
                  value={fullName}
                  onChangeText={setFullName}
                />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="DESIGNATION"
                  icon="briefcase-outline"
                  value={designation}
                  onChangeText={setDesignation}
                />
              </View>
            </View>

            <FormField
              label="AADHAAR NUMBER"
              icon="card-outline"
              value={aadhaarNumber}
              onChangeText={setAadhaarNumber}
            />
            <Text style={styles.aadhaarNote}>Kept securely for background verification purposes only.</Text>

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="save-outline" size={18} color={colors.white} />
                  <Text style={styles.saveBtnText}>Save Changes</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Additional Details ── */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionCardHead}>
            <View style={styles.sectionCardIcon}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} />
            </View>
            <View>
              <Text style={styles.sectionCardTitle}>Access & Assignment</Text>
              <Text style={styles.sectionCardSub}>Your airport access details</Text>
            </View>
          </View>
          <View style={styles.sectionCardBody}>
            <View style={styles.formRow}>
              <View style={{ flex: 1 }}>
                <FormField label="EMPLOYEE CODE"   icon="barcode-outline"   value={p.empCode}       editable={false} />
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="DEPARTMENT"      icon="layers-outline"    value={p.department}    editable={false} />
              </View>
            </View>
            <View style={styles.formRow}>
              <View style={{ flex: 1 }}>
                <FormField label="TERMINALS"       icon="airplane-outline"  value={p.terminals}     editable={false} />
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="AIRPORTS"        icon="location-outline"  value={p.airportsGiven} editable={false} />
              </View>
            </View>

            {p.zones && p.zones.length > 0 && (
              <View>
                <Text style={[styles.formLabel, { marginBottom: 8 }]}>ACCESS ZONES</Text>
                <View style={styles.zonesRow}>
                  {p.zones.map((z, i) => (
                    <View key={i} style={styles.zonePill}>
                      <Ionicons name="shield-outline" size={11} color={colors.primary} />
                      <Text style={styles.zonePillText}>Zone {z}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </View>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },

  // Top bar
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  topBarTitle: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.text },
  signOutBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8,
    borderWidth: 1, borderColor: colors.border,
  },
  signOutText: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.textSecondary },

  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, gap: 14 },

  // Page head
  pageHead: { marginBottom: 2 },
  pageTitle: { fontSize: typography.xl, fontFamily: typography.fontBold, color: colors.text },
  pageSubtitle: { fontSize: typography.sm, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },

  // Identity Card (left panel feel)
  identityCard: {
    backgroundColor: colors.surface,
    borderRadius: 16, padding: 20,
    alignItems: 'center',
    borderWidth: 1, borderColor: colors.border,
    elevation: 1,
  },
  avatarWrap: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  identityName: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.text },
  identityDesig: { fontSize: typography.xs, fontFamily: typography.fontMedium, color: colors.textMuted, letterSpacing: 0.5, marginTop: 3, marginBottom: 16 },
  identityDivider: { width: '100%', height: 1, backgroundColor: colors.border, marginBottom: 14 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', width: '100%', marginBottom: 12 },
  infoRowLabel: { fontSize: 9, fontFamily: typography.fontMedium, color: colors.textMuted, letterSpacing: 0.8, marginBottom: 1 },
  infoRowValue: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.text },

  // AEP dark card
  aepCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16, padding: 18,
    borderWidth: 1, borderColor: '#334155',
  },
  aepCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 14 },
  aepCardTitle: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: '#e2e8f0' },
  aepCardRow: { flexDirection: 'row', justifyContent: 'space-between' },
  aepCardLabel: { fontSize: 9, fontFamily: typography.fontMedium, color: '#94a3b8', letterSpacing: 0.8, marginBottom: 4 },
  aepCardValue: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: '#f1f5f9' },

  // Section card
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1, borderColor: colors.border,
    overflow: 'hidden',
    elevation: 1,
  },
  sectionCardHead: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  sectionCardIcon: {
    width: 34, height: 34, borderRadius: 10,
    backgroundColor: colors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  sectionCardTitle: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: colors.text },
  sectionCardSub: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 1 },
  sectionCardBody: { padding: 16, gap: 0 },

  // Form
  formRow: { flexDirection: 'row', gap: 12, marginBottom: 0 },
  formField: { marginBottom: 14 },
  formLabel: { fontSize: 9, fontFamily: typography.fontMedium, color: colors.textMuted, letterSpacing: 0.8, marginBottom: 6 },
  formInputWrap: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.background,
    borderWidth: 1.5, borderColor: colors.border,
    borderRadius: 10, paddingHorizontal: 12, height: 46,
  },
  formInput: {
    flex: 1, fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.text,
  },
  aadhaarNote: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: -6, marginBottom: 16 },

  saveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 10, height: 48, alignSelf: 'flex-end', paddingHorizontal: 24,
  },
  saveBtnText: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.white },

  // Zones
  zonesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  zonePill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8,
  },
  zonePillText: { fontSize: typography.xs, fontFamily: typography.fontSemiBold, color: colors.primary },
});
