import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  RefreshControl, StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import LoadingSpinner from '../../components/LoadingSpinner';
import { entityAPI } from '../../services/api';

const fmt = (d) => {
  if (!d) return '—';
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
    <View style={{ backgroundColor: bg, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5 }}>
      <Text style={{ fontSize: 9, fontFamily: typography.fontBold, color, letterSpacing: 0.6 }}>{label}</Text>
    </View>
  );
};

const InfoRow = ({ icon, label, value }) => (
  <View style={styles.infoRow}>
    <Ionicons name={icon} size={15} color={colors.textMuted} />
    <View style={{ flex: 1, marginLeft: 10 }}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || '—'}</Text>
    </View>
  </View>
);

export default function EntityStaffDetailScreen({ route, navigation }) {
  const { staffId } = route.params;
  const [staffMember, setStaffMember] = useState(null);
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [staffRes, certRes] = await Promise.all([
        entityAPI.getStaffById(staffId),
        entityAPI.getStaffCertificates(staffId),
      ]);
      setStaffMember(staffRes.data?.data ?? staffRes.data?.staff ?? staffRes.data);
      const certs = certRes.data?.data ?? certRes.data?.certificates ?? certRes.data ?? [];
      setCertificates(Array.isArray(certs) ? certs : []);
    } catch (err) {
      console.warn(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [staffId]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const onRefresh = () => { setRefreshing(true); fetchData(); };

  if (loading) return <LoadingSpinner />;
  const s = staffMember || {};

  const initials = (s.fullName || s.name || 'S').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.surface} />

      {/* ── Top bar with back ── */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>Staff Profile</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Identity card ── */}
        <View style={styles.identityCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <Text style={styles.name}>{s.fullName || s.name || 'Staff Member'}</Text>
          <Text style={styles.designation}>{s.designation?.toUpperCase() || 'STAFF'}</Text>
          {s.empCode && (
            <View style={styles.empCodePill}>
              <Ionicons name="barcode-outline" size={12} color={colors.primary} />
              <Text style={styles.empCodeText}>{s.empCode}</Text>
            </View>
          )}
        </View>

        {/* ── Personal info ── */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Ionicons name="person-outline" size={16} color={colors.primary} />
            <Text style={styles.cardTitle}>Personal Details</Text>
          </View>
          <InfoRow icon="mail-outline"          label="EMAIL"           value={s.user?.email} />
          <InfoRow icon="call-outline"          label="PHONE"           value={s.phoneNumber} />
          <InfoRow icon="card-outline"          label="AADHAAR"         value={s.aadhaarNumber} />
          <InfoRow icon="document-text-outline" label="AEP NUMBER"      value={s.aepNumber} />
          <InfoRow icon="layers-outline"        label="DEPARTMENT"      value={s.department} />
          <InfoRow icon="airplane-outline"      label="TERMINALS"       value={s.terminals} />
          <InfoRow icon="location-outline"      label="AIRPORTS"        value={s.airportsGiven} />
        </View>

        {/* ── Zones ── */}
        {s.zones && s.zones.length > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.primary} />
              <Text style={styles.cardTitle}>Access Zones</Text>
            </View>
            <View style={styles.zonesWrap}>
              {s.zones.map((z, i) => (
                <View key={i} style={styles.zonePill}>
                  <Text style={styles.zonePillText}>Zone {z}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* ── Certificates ── */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Ionicons name="ribbon-outline" size={16} color={colors.primary} />
            <Text style={styles.cardTitle}>Certificates ({certificates.length})</Text>
          </View>
          {certificates.length === 0 ? (
            <Text style={styles.emptyText}>No certificates on file.</Text>
          ) : (
            certificates.map((cert, i) => (
              <View key={cert.id ?? i} style={[styles.certRow, i < certificates.length - 1 && { borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }]}>
                <View style={styles.certIconBox}>
                  <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.certName}>{cert.type?.replace(/_/g, ' ')}</Text>
                  <Text style={styles.certDates}>
                    {fmt(cert.validFrom)} → {fmt(cert.validTo)}
                  </Text>
                </View>
                <Badge status={cert.status} validTo={cert.validTo} />
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },

  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 9,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.border,
  },
  topBarTitle: { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: colors.text },

  content: { padding: 16, paddingBottom: 48, gap: 12 },

  identityCard: {
    backgroundColor: colors.surface,
    borderRadius: 14, padding: 24, alignItems: 'center',
    borderWidth: 1, borderColor: colors.border,
  },
  avatar: {
    width: 64, height: 64, borderRadius: 20,
    backgroundColor: colors.primaryLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: 12,
  },
  avatarText: { fontSize: 26, fontFamily: typography.fontBold, color: colors.primary },
  name: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.text },
  designation: { fontSize: typography.xs, fontFamily: typography.fontMedium, color: colors.textMuted, letterSpacing: 0.5, marginTop: 3 },
  empCodePill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10,
    backgroundColor: colors.primaryLight, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8,
  },
  empCodeText: { fontSize: typography.xs, fontFamily: typography.fontSemiBold, color: colors.primary },

  card: {
    backgroundColor: colors.surface, borderRadius: 14,
    borderWidth: 1, borderColor: colors.border, overflow: 'hidden',
  },
  cardHead: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
    backgroundColor: '#fafafa',
  },
  cardTitle: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.text },

  infoRow: { flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  infoLabel: { fontSize: 9, fontFamily: typography.fontMedium, color: colors.textMuted, letterSpacing: 0.6, marginBottom: 2 },
  infoValue: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.text },

  zonesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 14 },
  zonePill: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7,
  },
  zonePillText: { fontSize: typography.xs, fontFamily: typography.fontSemiBold, color: colors.primary },

  certRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  certIconBox: {
    width: 30, height: 30, borderRadius: 7,
    backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center',
  },
  certName: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.text },
  certDates: { fontSize: 10, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },
  emptyText: { fontSize: typography.sm, fontFamily: typography.fontRegular, color: colors.textMuted, padding: 16, textAlign: 'center' },
});
