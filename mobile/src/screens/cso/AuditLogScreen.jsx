import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, FlatList, StyleSheet, TouchableOpacity, RefreshControl, StatusBar, Image, Keyboard
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import SearchBar from '../../components/SearchBar';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import { auditAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const actionConfig = {
  CREATE: { icon: 'add-circle-outline', color: colors.success, bg: colors.successLight },
  ADD: { icon: 'add-circle-outline', color: colors.success, bg: colors.successLight },
  UPDATE: { icon: 'create-outline', color: colors.info, bg: colors.infoLight },
  EDIT: { icon: 'create-outline', color: colors.info, bg: colors.infoLight },
  DELETE: { icon: 'trash-outline', color: colors.danger, bg: colors.dangerLight },
  REMOVE: { icon: 'trash-outline', color: colors.danger, bg: colors.dangerLight },
  LOGIN: { icon: 'pulse-outline', color: colors.info, bg: colors.infoLight },
  APPROVE: { icon: 'checkmark-circle-outline', color: colors.success, bg: colors.successLight },
  REJECT: { icon: 'close-circle-outline', color: colors.danger, bg: colors.dangerLight },
  DEFAULT: { icon: 'flash-outline', color: colors.textSecondary, bg: colors.surfaceAlt },
};

export default function AuditLogScreen() {
  const { logout } = useAuth();
  const [logs, setLogs] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await auditAPI.getLogs({ limit: 100 });
      const data = res.data.logs ?? res.data ?? [];
      setLogs(data);
      setFiltered(data);
    } catch (err) {
      console.warn(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  useEffect(() => {
    const q = search.toLowerCase();
    setFiltered(logs.filter(l =>
      l.action?.toLowerCase().includes(q) ||
      (l.user?.fullName || l.user?.name)?.toLowerCase().includes(q) ||
      l.entityType?.toLowerCase().includes(q) ||
      l.details?.toLowerCase().includes(q) ||
      l.user?.role?.toLowerCase().includes(q)
    ));
  }, [search, logs]);

  const onRefresh = () => { setRefreshing(true); fetchLogs(); };

  const handleSearch = () => {
    Keyboard.dismiss();
  };

  // Calculate Dynamic Stats
  const todayCount = logs.filter(
    (l) => new Date(l.timestamp || l.createdAt).toDateString() === new Date().toDateString()
  ).length;
  const uniqueUsers = new Set(logs.map((l) => l.user?.id || l.userId)).size;

  const renderItem = ({ item }) => {
    const action = (item.action || 'DEFAULT').toUpperCase();
    const config = actionConfig[action] || actionConfig.DEFAULT;
    
    return (
      <View style={styles.logCard}>
        <View style={[styles.iconContainer, { backgroundColor: config.bg }]}>
          <Ionicons name={config.icon} size={20} color={config.color} />
        </View>
        <View style={styles.cardContent}>
          <View style={styles.logTop}>
            <Text style={styles.actionTitle} numberOfLines={1}>
              {item.action || 'System Event'}
            </Text>
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{item.user?.role || 'CSO'}</Text>
            </View>
          </View>
          
          <Text style={styles.systemEventText}>System Event</Text>

          <View style={styles.logBottom}>
            <View style={styles.userInfo}>
              <View style={styles.userAvatar}>
                <Text style={styles.avatarText}>{(item.user?.fullName || item.user?.name || 'U').charAt(0)}</Text>
              </View>
              <View>
                <Text style={styles.userName}>{item.user?.fullName || item.user?.name || 'System Admin'}</Text>
                <Text style={styles.userEmail}>{item.user?.email || 'admin@kial.com'}</Text>
              </View>
            </View>
            
            <View style={styles.timeInfo}>
              <Text style={styles.logDate}>{new Date(item.timestamp || item.createdAt).toLocaleDateString('en-GB')}</Text>
              <View style={styles.timeRow}>
                <Ionicons name="time-outline" size={10} color={colors.textMuted} />
                <Text style={styles.logTime}>
                  {new Date(item.timestamp || item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </View>
    );
  };

  if (loading) return <LoadingSpinner />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={colors.primary} />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Image source={require('../../assets/logo.png')} style={styles.headerLogo} resizeMode="contain" />
          <View>
            <Text style={styles.headerTitle}>Audit Logs</Text>
            <Text style={styles.headerSub}>Track system activities</Text>
          </View>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        {/* Stats Row */}
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: '#E0F2FE' }]}>
            <View style={styles.statIconCircle}>
              <Ionicons name="pulse-outline" size={18} color={colors.info} />
            </View>
            <View>
              <Text style={styles.statLabel}>TODAY</Text>
              <Text style={styles.statValue}>{todayCount} Events</Text>
            </View>
          </View>

          <View style={[styles.statCard, { backgroundColor: '#D1FADF' }]}>
            <View style={styles.statIconCircle}>
              <Ionicons name="people-outline" size={18} color={colors.success} />
            </View>
            <View>
              <Text style={styles.statLabel}>ACTIVE USERS</Text>
              <Text style={styles.statValue}>{uniqueUsers}</Text>
            </View>
          </View>
        </View>

        <SearchBar 
          value={search} 
          onChangeText={setSearch} 
          onSearch={handleSearch}
          placeholder="Search audit logs..." 
          style={styles.searchBar} 
        />

        <FlatList
          data={filtered}
          keyExtractor={(item, i) => item.id?.toString() || i.toString()}
          renderItem={renderItem}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListEmptyComponent={<EmptyState icon="shield-checkmark-outline" title="No activity logs found" />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: 20, 
    paddingVertical: 16, 
    backgroundColor: colors.primary 
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerLogo: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#fff' },
  headerTitle: { fontSize: 20, fontFamily: typography.fontBold, color: colors.white, letterSpacing: -0.5 },
  headerSub: { fontSize: 12, fontFamily: typography.fontRegular, color: 'rgba(255,255,255,0.7)', marginTop: -2 },
  logoutBtn: { 
    width: 40, 
    height: 40, 
    borderRadius: 12, 
    backgroundColor: 'rgba(255,255,255,0.15)', 
    alignItems: 'center', 
    justifyContent: 'center' 
  },
  body: { 
    flex: 1, 
    backgroundColor: colors.background, 
    borderTopLeftRadius: 32, 
    borderTopRightRadius: 32, 
    padding: 20 
  },
  statsRow: { 
    flexDirection: 'row', 
    gap: 12, 
    marginBottom: 20 
  },
  statCard: { 
    flex: 1, 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 10, 
    padding: 12, 
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.05)'
  },
  statIconCircle: { 
    width: 32, 
    height: 32, 
    borderRadius: 10, 
    backgroundColor: colors.white, 
    alignItems: 'center', 
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1
  },
  statLabel: { fontSize: 8, fontFamily: typography.fontBold, color: colors.textSecondary, letterSpacing: 1 },
  statValue: { fontSize: 13, fontFamily: typography.fontBold, color: colors.text, marginTop: -1 },
  searchBar: { 
    marginBottom: 20,
    backgroundColor: colors.surfaceAlt,
    borderRadius: 16,
    height: 52
  },
  logCard: { 
    flexDirection: 'row', 
    gap: 12, 
    backgroundColor: colors.surface, 
    borderRadius: 24, 
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: colors.border + '50'
  },
  iconContainer: { 
    width: 48, 
    height: 48, 
    borderRadius: 16, 
    alignItems: 'center', 
    justifyContent: 'center' 
  },
  cardContent: { flex: 1 },
  logTop: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between',
    marginBottom: 2
  },
  actionTitle: { 
    fontSize: 14, 
    fontFamily: typography.fontBold, 
    color: colors.text,
    flex: 1,
    marginRight: 8
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: colors.surfaceAlt,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border
  },
  roleText: {
    fontSize: 9,
    fontFamily: typography.fontBold,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5
  },
  systemEventText: {
    fontSize: 10,
    fontFamily: typography.fontBold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginBottom: 12
  },
  logBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between'
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1
  },
  userAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.infoLight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.info + '30'
  },
  avatarText: {
    fontSize: 10,
    fontFamily: typography.fontBold,
    color: colors.info
  },
  userName: {
    fontSize: 12,
    fontFamily: typography.fontBold,
    color: colors.text
  },
  userEmail: {
    fontSize: 10,
    fontFamily: typography.fontRegular,
    color: colors.textMuted,
    marginTop: -1
  },
  timeInfo: {
    alignItems: 'flex-end'
  },
  logDate: {
    fontSize: 12,
    fontFamily: typography.fontBold,
    color: colors.text
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 2
  },
  logTime: {
    fontSize: 10,
    fontFamily: typography.fontBold,
    color: colors.textMuted
  },
});
