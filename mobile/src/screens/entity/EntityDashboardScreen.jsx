import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, FlatList,
  TouchableOpacity, RefreshControl, StatusBar, Alert, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import LoadingSpinner from '../../components/LoadingSpinner';
import { entityAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Badge, RequestCertModal, fmt, daysLeft } from './EntityDashboardHelpers';

const { width } = Dimensions.get('window');
const TABS = ['Overview', 'Staff & Certificates'];

// ── Components ───────────────────────────────────────────────────────────────

const StatBox = ({ label, value, icon, color }) => (
  <View style={styles.statBox}>
    <View style={[styles.statIcon, { backgroundColor: color + '15' }]}>
      <Ionicons name={icon} size={18} color={color} />
    </View>
    <View style={{ alignItems: 'flex-start' }}>
      <Text style={styles.statVal}>{value ?? 0}</Text>
      <Text style={styles.statLbl}>{label}</Text>
    </View>
  </View>
);

const CompBar = ({ label, value, total, color }) => {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
        <Text style={styles.compLabel}>{label}</Text>
        <Text style={[styles.compLabel, { color, fontFamily: typography.fontBold }]}>{value}</Text>
      </View>
      <View style={styles.compBg}>
        <View style={[styles.compFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
};

// ── Tabs ─────────────────────────────────────────────────────────────────────

function OverviewTab({ stats }) {
  const s = stats || {};
  const total = (s.validCertificates||0) + (s.expiringSoon||0) + (s.expiredCertificates||0);
  const attention = (s.expiringSoon||0) + (s.expiredCertificates||0);

  return (
    <ScrollView contentContainerStyle={styles.tabContent} showsVerticalScrollIndicator={false}>
      {/* Stats Grid */}
      <View style={styles.statsGrid}>
        <StatBox label="Total Staff" value={s.totalStaff} icon="people-outline" color="#6366f1" />
        <StatBox label="Staff Certificates" value={s.staffCertificates} icon="ribbon-outline" color="#ef4444" />
        <StatBox label="Entity Certificates" value={s.entityCertificates} icon="document-text-outline" color="#f59e0b" />
        <StatBox label="Valid Certificates" value={s.validCertificates} icon="checkmark-circle-outline" color="#10b981" />
      </View>

      <View style={styles.row}>
        {/* Certificate Trend (Mocked) */}
        <View style={[styles.card, { flex: 1, marginRight: 6 }]}>
           <View style={{flexDirection:'row', justifyContent:'space-between', alignItems:'center', marginBottom:12}}>
              <Text style={styles.cardTitle}>Certificate Trend</Text>
              <View style={styles.trendBadge}><Text style={styles.trendBadgeText}>+ 9%</Text></View>
           </View>
           <Text style={styles.bigNum}>9</Text>
           <Text style={styles.subText}>Total certificates issued</Text>
           {/* Simple SVG/View path mock for trend */}
           <View style={styles.mockChart}>
             <View style={styles.mockChartLine} />
             <View style={styles.mockChartHump} />
           </View>
        </View>

        {/* Top Staff (Mocked) */}
        <View style={[styles.card, { flex: 1, marginLeft: 6 }]}>
           <Text style={styles.cardTitle}>Top Staff</Text>
           <Text style={styles.subText}>By certificate count</Text>
           <View style={styles.mockBarChart}>
              <View style={[styles.mockBar, {height: '80%'}]} />
              <View style={[styles.mockBar, {height: '40%'}]} />
              <View style={[styles.mockBar, {height: '60%'}]} />
              <View style={[styles.mockBar, {height: '30%'}]} />
              <View style={[styles.mockBar, {height: '50%'}]} />
           </View>
           <View style={styles.mockBarLabels}>
             {['Rh', 'Ar', 'Ne', 'Ra', 'Sn'].map(l => <Text key={l} style={styles.barLabel}>{l}</Text>)}
           </View>
        </View>
      </View>

      {/* Attention Card */}
      <View style={styles.attentionCard}>
        <View style={styles.attentionHeader}>
          <View style={styles.attentionIconWrap}>
            <Ionicons name="alert-circle-outline" size={24} color="#fff" />
          </View>
          <View>
            <Text style={styles.attentionValue}>{attention}</Text>
            <Text style={styles.attentionLabel}>Attention Needed</Text>
          </View>
        </View>
        <View style={styles.attentionStatusBox}>
           <View style={{flexDirection:'row', alignItems:'center', gap: 6}}>
             <View style={styles.attentionDot} />
             <Text style={styles.attentionStatusTitle}>Status Update</Text>
           </View>
           <Text style={styles.attentionStatusTxt}>
             You have {s.expiringSoon||0} certificates expiring soon and {s.expiredCertificates||0} already expired. Please renew immediately.
           </Text>
        </View>
      </View>

      <View style={styles.row}>
          {/* Compliance Breakdown */}
          <View style={[styles.card, { flex: 1 }]}>
            <Text style={styles.cardTitle}>Compliance Breakdown</Text>
            <CompBar label="Valid" value={s.validCertificates||0} total={total} color="#10b981" />
            <CompBar label="Expiring" value={s.expiringSoon||0} total={total} color="#f59e0b" />
            <CompBar label="Expired" value={s.expiredCertificates||0} total={total} color="#ef4444" />
            <Text style={styles.compNote}>Compliance data updated just now.</Text>
          </View>
      </View>

      {/* Action Required */}
      <View style={styles.card}>
         <View style={{flexDirection:'row', alignItems:'center', gap: 8, marginBottom: 12}}>
            <Ionicons name="warning-outline" size={18} color="#f59e0b" />
            <Text style={styles.cardTitle}>Action Required</Text>
         </View>
         <Text style={styles.actionTxt}>• {s.expiredCertificates||0} certificates have expired. Renewal required.</Text>
         <Text style={styles.actionTxt}>• {s.expiringSoon||0} certificates are expiring within 30 days.</Text>
      </View>
    </ScrollView>
  );
}

// ── (The rest of the Tabs: EntityCertsTab, StaffCertsTab remain similar but updated styles) ──


function StaffCertsTab({ staff, navigation, refreshing, onRefresh }) {
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.subHeader}>
        <Text style={styles.subHeaderTitle}>Entity Staff Members</Text>
      </View>
      <FlatList
        data={staff}
        keyExtractor={item => item.id?.toString()}
        contentContainerStyle={styles.tabContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        renderItem={({ item }) => {
          const initials = (item.fullName || item.name || 'S').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
          const expired = (item.certificates||[]).some(c => daysLeft(c.validTo) < 0);
          return (
            <TouchableOpacity 
              style={styles.itemCard} 
              onPress={() => navigation.navigate('EntityStaffDetail', { staffId: item.id })}
            >
              <View style={[styles.avatar, {width:32, height:32, borderRadius:8}]}>
                <Text style={[styles.avatarText, {fontSize:12}]}>{initials}</Text>
              </View>
              <View style={{flex:1}}>
                <Text style={styles.itemName}>{item.fullName}</Text>
                <Text style={styles.itemSub}>{item.designation} • ID: {item.empCode || 'N/A'}</Text>
              </View>
              {expired ? (
                 <View style={[styles.pendingTag, {backgroundColor:'#FEE2E2'}]}><Text style={[styles.pendingTagTxt, {color:'#991B1B'}]}>Expired</Text></View>
              ) : (
                 <View style={[styles.pendingTag, {backgroundColor:'#fcfdfe'}]}><Text style={[styles.pendingTagTxt, {color:'#94a3b8'}]}>No certs</Text></View>
              )}
              <Ionicons name="eye-outline" size={16} color="#94a3b8" style={{marginLeft:8}} />
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

// ── Main Dashboard Screen ─────────────────────────────────────────────────────

export default function EntityDashboardScreen({ navigation }) {
  const { user, logout } = useAuth();
  const [stats, setStats] = useState(null);
  const [staff, setStaff] = useState([]);
  const [certs, setCerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState(0);

  const fetchAll = useCallback(async () => {
    try {
      const [dashRes, staffRes, certRes, entCertsRes] = await Promise.all([
        entityAPI.getDashboard(),
        entityAPI.getStaff(),
        entityAPI.getCertificates(),
        entityAPI.getEntityCertificates(),
      ]);
      const dashData = dashRes.data?.data ?? dashRes.data;
      const staffData = Array.isArray(staffRes.data?.data) ? staffRes.data.data : (Array.isArray(staffRes.data?.staff) ? staffRes.data.staff : []);
      const certData = Array.isArray(certRes.data?.data) ? certRes.data.data : (Array.isArray(certRes.data?.certificates) ? certRes.data.certificates : []);
      const entCertData = Array.isArray(entCertsRes.data?.data) ? entCertsRes.data.data : (Array.isArray(entCertsRes.data?.certificates) ? entCertsRes.data.certificates : []);

      const sc = dashData.staffCompliance || { expired: 0, expiringSoon: 0, valid: 0 };
      const ec = dashData.entityCompliance || { expired: 0, expiringSoon: 0, valid: 0 };

      setStats({
        ...dashData,
        totalStaff: staffData.length,
        staffCertificates: certData.length,
        entityCertificates: entCertData.length,
        validCertificates: (sc.valid || 0) + (ec.valid || 0),
        expiringSoon: (sc.expiringSoon || 0) + (ec.expiringSoon || 0),
        expiredCertificates: (sc.expired || 0) + (ec.expired || 0),
      });
      setStaff(staffData);
      setCerts(certData);
    } catch (err) {
      console.warn(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  const onRefresh = () => { setRefreshing(true); fetchAll(); };

  if (loading) return <LoadingSpinner />;

  const entity = stats?.entity || {};

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />

      {/* Top Header */}
      <View style={styles.topHeader}>
        <Text style={styles.topHeaderTitle}>Dashboard</Text>
        <TouchableOpacity style={styles.signOutBtn} onPress={logout}>
          <Ionicons name="log-out-outline" size={14} color="#64748b" />
          <Text style={styles.signOutText}>Sign out</Text>
        </TouchableOpacity>
      </View>

      {/* Entity Info Strip */}
      <View style={styles.entityStrip}>
        <View>
          <Text style={styles.entityName}>{entity.name || user?.entityName}</Text>
          <View style={{flexDirection:'row', alignItems:'center', gap: 6, marginTop: 2}}>
             <Text style={styles.entitySub}>{entity.category || 'Maintenance'}</Text>
             <View style={styles.approvedTag}><Text style={styles.approvedTagTxt}>APPROVED</Text></View>
          </View>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabContainer}>
        {TABS.map((t, i) => (
          <TouchableOpacity 
            key={t} 
            style={[styles.tab, activeTab === i && styles.tabActive]}
            onPress={() => setActiveTab(i)}
          >
            <Text style={[styles.tabText, activeTab === i && styles.tabTextActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Tab Content */}
      <View style={{ flex: 1 }}>
        {activeTab === 0 && <OverviewTab stats={stats} />}
        {activeTab === 1 && <StaffCertsTab staff={staff} navigation={navigation} refreshing={refreshing} onRefresh={onRefresh} />}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  topHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  topHeaderTitle: { fontSize: 18, fontFamily: typography.fontBold, color: colors.text },
  signOutBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#f1f5f9' },
  signOutText: { fontSize: 12, fontFamily: typography.fontMedium, color: '#64748b' },

  entityStrip: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, backgroundColor: '#fff' },
  entityName: { fontSize: 20, fontFamily: typography.fontBold, color: colors.text },
  entitySub: { fontSize: 12, fontFamily: typography.fontRegular, color: '#94a3b8' },
  approvedTag: { backgroundColor: '#D1FAE5', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  approvedTagTxt: { fontSize: 8, fontFamily: typography.fontBold, color: '#065F46' },
  shareBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#ef4444', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  shareBtnTxt: { fontSize: 13, fontFamily: typography.fontBold, color: '#fff' },

  tabContainer: { flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 14, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.text },
  tabText: { fontSize: 12, fontFamily: typography.fontMedium, color: '#94a3b8' },
  tabTextActive: { color: colors.text, fontFamily: typography.fontBold },

  tabContent: { padding: 16, paddingBottom: 40 },

  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
  statBox: { width: (width - 42) / 2, backgroundColor: '#fff', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#f1f5f9', flexDirection: 'row', alignItems: 'center', gap: 10 },
  statIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  statVal: { fontSize: 18, fontFamily: typography.fontBold, color: colors.text },
  statLbl: { fontSize: 10, fontFamily: typography.fontRegular, color: '#94a3b8' },

  row: { flexDirection: 'row', marginBottom: 12 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#f1f5f9' },
  cardTitle: { fontSize: 14, fontFamily: typography.fontBold, color: colors.text },
  subText: { fontSize: 10, fontFamily: typography.fontRegular, color: '#94a3b8', marginTop: 2 },
  bigNum: { fontSize: 24, fontFamily: typography.fontBold, color: colors.text, marginTop: 12 },
  trendBadge: { backgroundColor: '#D1FAE5', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  trendBadgeText: { fontSize: 8, fontFamily: typography.fontBold, color: '#065F46' },

  mockChart: { height: 40, marginTop: 12, justifyContent: 'flex-end' },
  mockChartLine: { height: 2, backgroundColor: '#ef4444', width: '100%' },
  mockChartHump: { position: 'absolute', bottom: 0, right: 10, width: 30, height: 20, backgroundColor: '#ef444430', borderTopLeftRadius: 15, borderTopRightRadius: 15 },

  mockBarChart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 60, marginTop: 12 },
  mockBar: { width: 14, backgroundColor: '#ef4444', borderRadius: 2 },
  mockBarLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  barLabel: { fontSize: 8, fontFamily: typography.fontRegular, color: '#94a3b8' },

  attentionCard: { backgroundColor: '#ef4444', borderRadius: 20, padding: 20, marginBottom: 12 },
  attentionHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 },
  attentionIconWrap: { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  attentionValue: { fontSize: 28, fontFamily: typography.fontBold, color: '#fff' },
  attentionLabel: { fontSize: 12, fontFamily: typography.fontRegular, color: 'rgba(255,255,255,0.8)' },
  attentionStatusBox: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, padding: 14 },
  attentionDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fbbf24' },
  attentionStatusTitle: { fontSize: 11, fontFamily: typography.fontBold, color: '#fff' },
  attentionStatusTxt: { fontSize: 11, fontFamily: typography.fontRegular, color: 'rgba(255,255,255,0.9)', marginTop: 4, lineHeight: 16 },

  compLabel: { fontSize: 11, fontFamily: typography.fontMedium, color: '#64748b' },
  compBg: { height: 6, backgroundColor: '#f1f5f9', borderRadius: 3, overflow: 'hidden' },
  compFill: { height: '100%', borderRadius: 3 },
  compNote: { fontSize: 9, fontFamily: typography.fontRegular, color: '#cbd5e1', marginTop: 8, textAlign: 'center' },

  actionTxt: { fontSize: 11, fontFamily: typography.fontRegular, color: '#64748b', marginTop: 4 },

  subHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  subHeaderTitle: { fontSize: 15, fontFamily: typography.fontBold, color: colors.text },
  reqBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#1e293b', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  reqBtnTxt: { fontSize: 11, fontFamily: typography.fontBold, color: '#fff' },

  itemCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#f1f5f9', marginBottom: 10 },
  itemIconWrap: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center' },
  itemName: { fontSize: 14, fontFamily: typography.fontSemiBold, color: colors.text },
  itemSub: { fontSize: 11, fontFamily: typography.fontRegular, color: '#94a3b8', marginTop: 2 },
  pendingTag: { backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  pendingTagTxt: { fontSize: 8, fontFamily: typography.fontBold, color: '#92400E' },

  avatar: { backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: typography.fontBold, color: colors.primary },
});
