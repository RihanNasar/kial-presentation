import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  RefreshControl, StatusBar, Alert, Image,
} from 'react-native';
import Svg, { Circle, G, Text as SvgText } from 'react-native-svg';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import StatsCard from '../../components/StatsCard';
import LoadingSpinner from '../../components/LoadingSpinner';
import { dashboardAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

// ── SVG Donut Chart ──────────────────────────────────────────────────────────
function DonutChart({ size = 100, strokeWidth = 10, segments, centerLabel, centerSub }) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const cx = size / 2;
  const cy = size / 2;

  let offset = 0;
  // Start from top (-90 degrees => rotate the whole group)
  const arcs = segments.map((seg) => {
    const dashArray = (seg.pct / 100) * circumference;
    const dashOffset = circumference - dashArray;
    const arcOffset = offset;
    offset += dashArray;
    return { ...seg, dashArray, dashOffset: circumference - dashArray, arcOffset };
  });

  return (
    <Svg width={size} height={size}>
      {/* background circle */}
      <Circle
        cx={cx} cy={cy} r={radius}
        fill="none"
        stroke="#f1f5f9"
        strokeWidth={strokeWidth}
      />
      <G rotation="-90" origin={`${cx}, ${cy}`}>
        {arcs.map((arc, i) => (
          <Circle
            key={i}
            cx={cx} cy={cy} r={radius}
            fill="none"
            stroke={arc.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${arc.dashArray} ${circumference - arc.dashArray}`}
            strokeDashoffset={-arc.arcOffset}
            strokeLinecap="butt"
          />
        ))}
      </G>
      {centerLabel !== undefined && (
        <>
          <SvgText
            x={cx} y={cy - 4}
            textAnchor="middle"
            fontSize="15"
            fontWeight="700"
            fill={colors.text}
          >
            {centerLabel}
          </SvgText>
          {centerSub && (
            <SvgText
              x={cx} y={cy + 13}
              textAnchor="middle"
              fontSize="9"
              fill={colors.textMuted}
            >
              {centerSub}
            </SvgText>
          )}
        </>
      )}
    </Svg>
  );
}

// ── Segmented Bar ────────────────────────────────────────────────────────────
function SegmentedBar({ segments, height = 8 }) {
  const total = segments.reduce((s, g) => s + g.value, 0) || 1;
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: '#f1f5f9' }}>
      {segments.map((seg, i) => (
        <View
          key={i}
          style={{ flex: seg.value / total, backgroundColor: seg.color }}
        />
      ))}
    </View>
  );
}

// ── Legend Dot ───────────────────────────────────────────────────────────────
const LegendItem = ({ color, label, value }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
    <Text style={{ fontSize: 11, fontFamily: typography.fontRegular, color: colors.textSecondary, flex: 1 }}>{label}</Text>
    <Text style={{ fontSize: 11, fontFamily: typography.fontBold, color: colors.text }}>{value}</Text>
  </View>
);

// ── Main Screen ──────────────────────────────────────────────────────────────
export default function CSODashboardScreen({ navigation }) {
  const { user, logout } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const res = await dashboardAPI.getCSOStats();
      setStats(res.data.data ?? res.data);
    } catch (err) {
      console.warn('Dashboard fetch failed:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchStats(); }, [fetchStats]);
  const onRefresh = () => { setRefreshing(true); fetchStats(); };

  if (loading) return <LoadingSpinner message="Loading dashboard..." />;

  const apiData = stats || {};
  const totalCertificates = apiData.totals?.certificates ?? 0;
  const valid    = apiData.compliance?.valid       ?? 0;
  const expiring = apiData.compliance?.expiringSoon ?? 0;
  const expired  = apiData.compliance?.expired      ?? 0;

  const complianceRate = totalCertificates > 0
    ? Math.round((valid / totalCertificates) * 100)
    : 0;

  const s = {
    totalEntities:    apiData.totals?.entities       ?? 0,
    totalStaff:       apiData.totals?.staff           ?? 0,
    totalCertificates,
    pendingApprovals: apiData.pendingApprovals        ?? 0,
    complianceRate,
    recentActivity:   apiData.recentActivities        || [],
  };

  // ── Donut segments ──
  const certTotal = (valid + expiring + expired) || 1;
  const certSegments = [
    { pct: (valid    / certTotal) * 100, color: '#10b981', label: 'Valid',    value: valid    },
    { pct: (expiring / certTotal) * 100, color: '#f59e0b', label: 'Expiring', value: expiring },
    { pct: (expired  / certTotal) * 100, color: '#ef4444', label: 'Expired',  value: expired  },
  ].filter(s => s.value > 0);

  // if zero data show full grey
  const certSegmentsFinal = certSegments.length > 0
    ? certSegments
    : [{ pct: 100, color: '#e2e8f0', label: 'No data', value: 0 }];

  const complianceSegments = [
    { pct: complianceRate,       color: '#6366f1' },
    { pct: 100 - complianceRate, color: '#e2e8f0' },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={colors.primary} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Image source={require('../../assets/logo.png')} style={styles.headerLogo} resizeMode="contain" />
          <View>
            <Text style={styles.greeting}>Good day,</Text>
            <Text style={styles.userName}>{user?.name || user?.fullName || 'CSO Officer'}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.dashboardTitle}>Dashboard</Text>
        <Text style={styles.dashboardSub}>Security compliance overview</Text>

        {/* Expiring Alert Card */}
        <TouchableOpacity
          style={styles.alertCardFull}
          onPress={() => navigation.navigate('SystemOverview')}
        >
          <View style={styles.alertHeaderRow}>
            <View style={styles.alertIconWrap}>
              <Ionicons name="warning-outline" size={20} color={colors.danger} />
            </View>
            <View>
              <Text style={styles.alertLabel}>CERTIFICATES EXPIRING SOON</Text>
              <Text style={styles.alertValue}>{expiring}</Text>
            </View>
          </View>
          <View style={styles.criticalBadge}>
            <View style={styles.criticalDot} />
            <Text style={styles.criticalLabel}>ATTENTION REQUIRED</Text>
          </View>
          <Text style={styles.criticalDesc}>
            {expired} certificate{expired !== 1 ? 's' : ''} expired. {expiring} expiring within 30 days.
          </Text>
        </TouchableOpacity>

        {/* Primary stat cards row */}
        <View style={styles.statsRow}>
          <StatsCard label="Active Entities"  value={s.totalEntities}    icon="business-outline"         color={colors.primary} />
          <StatsCard label="Total Staff"       value={s.totalStaff}       icon="person-outline"           color="#6366F1" />
        </View>
        <View style={styles.statsRow}>
          <StatsCard label="Pending Approvals" value={s.pendingApprovals} icon="checkmark-done-outline"   color={colors.success} />
          <StatsCard label="Total Certs"        value={s.totalCertificates} icon="ribbon-outline"          color="#f59e0b" />
        </View>

        <View style={styles.sectionDivider} />

        {/* ── Charts Row ── */}
        <View style={styles.chartsRow}>

          {/* Certificates Donut */}
          <View style={styles.chartCard}>
            <Text style={styles.chartCardTitle}>Certificates</Text>
            <Text style={styles.chartCardSub}>By status</Text>
            <View style={{ alignItems: 'center', marginVertical: 8 }}>
              <DonutChart
                size={110}
                strokeWidth={14}
                segments={certSegmentsFinal}
                centerLabel={totalCertificates}
                centerSub="total"
              />
            </View>
            <SegmentedBar
              segments={[
                { value: valid,    color: '#10b981' },
                { value: expiring, color: '#f59e0b' },
                { value: expired,  color: '#ef4444' },
              ]}
              height={6}
            />
            <LegendItem color="#10b981" label="Valid"    value={valid}    />
            <LegendItem color="#f59e0b" label="Expiring" value={expiring} />
            <LegendItem color="#ef4444" label="Expired"  value={expired}  />
          </View>

          {/* Compliance Rate Donut */}
          <View style={styles.chartCard}>
            <Text style={styles.chartCardTitle}>Compliance</Text>
            <Text style={styles.chartCardSub}>Valid ratio</Text>
            <View style={{ alignItems: 'center', marginVertical: 8 }}>
              <DonutChart
                size={110}
                strokeWidth={14}
                segments={complianceSegments}
                centerLabel={`${complianceRate}%`}
                centerSub="compliant"
              />
            </View>
            <SegmentedBar
              segments={[
                { value: complianceRate,       color: '#6366f1' },
                { value: 100 - complianceRate, color: '#e2e8f0' },
              ]}
              height={6}
            />
            <LegendItem color="#6366f1" label="Compliant"     value={`${complianceRate}%`}       />
            <LegendItem color="#e2e8f0" label="Non-compliant" value={`${100-complianceRate}%`} />
          </View>
        </View>

        <View style={styles.sectionDivider} />

        {/* Quick Actions */}
        <Text style={styles.sectionTitle}>Quick Actions</Text>
        <View style={styles.actionsGrid}>
          {[
            { label: 'Add Staff',       icon: 'person-add-outline',         screen: 'AddStaff',      color: colors.primary },
            { label: 'View Approvals',  icon: 'checkmark-circle-outline',   screen: 'Approvals',     color: colors.warning },
            { label: 'Entities',        icon: 'business-outline',           screen: 'Entities',      color: '#6366F1' },
            { label: 'Import Data',     icon: 'cloud-upload-outline',       screen: 'ImportData',    color: '#f59e0b' },
            { label: 'System Overview', icon: 'analytics-outline',          screen: 'SystemOverview',color: colors.info },
            { label: 'Audit Logs',      icon: 'shield-checkmark-outline',   screen: 'AuditLog',      color: '#10b981' },
          ].map((action) => (
            <TouchableOpacity
              key={action.label}
              style={styles.actionCard}
              onPress={() => navigation.navigate(action.screen)}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIcon, { backgroundColor: action.color + '18' }]}>
                <Ionicons name={action.icon} size={24} color={action.color} />
              </View>
              <Text style={styles.actionLabel}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Recent Activity */}
        {s.recentActivity?.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Recent Activity</Text>
            {s.recentActivity.slice(0, 5).map((item, i) => (
              <View key={i} style={styles.activityRow}>
                <View style={styles.activityDot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.activityText}>{item.action || item.description}</Text>
                  <Text style={styles.activityTime}>
                    {new Date(item.timestamp || item.createdAt).toLocaleString()}
                  </Text>
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 12,
    backgroundColor: colors.primary,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerLogo: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#fff' },
  greeting: { fontSize: typography.sm, fontFamily: typography.fontRegular, color: 'rgba(255,255,255,0.7)' },
  userName: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.white },
  logoutBtn: { padding: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)' },

  scroll: { flex: 1, backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  content: { padding: 20, paddingBottom: 40 },

  dashboardTitle: { fontSize: typography.xl, fontFamily: typography.fontBold, color: colors.text, marginTop: 6, marginBottom: 2 },
  dashboardSub:   { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted, marginBottom: 18 },

  alertCardFull: {
    backgroundColor: colors.surface,
    borderRadius: 16, padding: 20, marginBottom: 18,
    elevation: 3, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    borderWidth: 1, borderColor: '#fee2e2',
  },
  alertHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  alertIconWrap:  { width: 44, height: 44, borderRadius: 12, backgroundColor: '#fee2e2', alignItems: 'center', justifyContent: 'center' },
  alertValue:     { fontSize: 34, fontFamily: typography.fontBold, color: colors.text, lineHeight: 38 },
  alertLabel:     { fontSize: 9, fontFamily: typography.fontBold, color: colors.textMuted, letterSpacing: 0.8 },
  criticalBadge:  { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  criticalDot:    { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.danger },
  criticalLabel:  { fontSize: 10, fontFamily: typography.fontBold, color: colors.danger, letterSpacing: 0.5 },
  criticalDesc:   { fontSize: 12, fontFamily: typography.fontRegular, color: colors.textSecondary, lineHeight: 18 },

  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },

  sectionDivider: { height: 1, backgroundColor: colors.border, marginVertical: 14 },

  // Charts
  chartsRow: { flexDirection: 'row', gap: 12 },
  chartCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 18, padding: 16,
    elevation: 2, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
    borderWidth: 1, borderColor: colors.border,
  },
  chartCardTitle: { fontSize: 13, fontFamily: typography.fontBold, color: colors.text },
  chartCardSub:   { fontSize: 10, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 1 },

  // Quick actions
  sectionTitle:  { fontSize: typography.base, fontFamily: typography.fontSemiBold, color: colors.text, marginBottom: 12, marginTop: 4 },
  actionsGrid:   { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 24 },
  actionCard:    {
    width: '30.5%',
    backgroundColor: colors.surface, borderRadius: 14, padding: 14,
    alignItems: 'center', gap: 8,
    elevation: 2, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
    borderWidth: 1, borderColor: colors.border,
  },
  actionIcon:  { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 10, fontFamily: typography.fontMedium, color: colors.text, textAlign: 'center' },

  // Activity
  activityRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 10,
    backgroundColor: colors.surface, borderRadius: 12, padding: 14, elevation: 1,
    borderWidth: 1, borderColor: colors.border,
  },
  activityDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 4 },
  activityText: { fontSize: typography.sm, fontFamily: typography.fontRegular, color: colors.text },
  activityTime: { fontSize: typography.xs, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },
});
