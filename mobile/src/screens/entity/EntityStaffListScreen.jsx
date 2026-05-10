import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, FlatList, StyleSheet, TouchableOpacity,
  RefreshControl, StatusBar, TextInput, Alert, Modal,
  ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import { entityAPI, authAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

// ── Helpers ───────────────────────────────────────────────────────────────────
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
    <View style={{ backgroundColor: bg, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5 }}>
      <Text style={{ fontSize: 9, fontFamily: typography.fontBold, color, letterSpacing: 0.5 }}>{label}</Text>
    </View>
  );
};

// ── Staff Member Card ──────────────────────────────────────────────────────────
const StaffCard = ({ item, expanded, onToggle, onView, onEdit, onDelete, onAddCert }) => {
  const name = item.fullName || item.name || 'Staff';
  const initials = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  const certs = item.certificates || [];
  const expiredCount = certs.filter(c => daysLeft(c.validTo) < 0).length;

  return (
    <View style={styles.card}>
      {/* Header / Info */}
      <TouchableOpacity 
        style={styles.cardHeader} 
        onPress={onToggle}
        activeOpacity={0.7}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.sub}>{item.designation || 'Staff Member'}</Text>
          {item.empCode && <Text style={styles.code}>ID: {item.empCode}</Text>}
        </View>
        
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {expiredCount > 0 && (
               <View style={styles.expiredBadge}>
                 <Text style={styles.expiredBadgeText}>Expired</Text>
               </View>
            )}
            <TouchableOpacity onPress={() => onView(item)}>
              <Ionicons name="eye-outline" size={18} color="#94a3b8" />
            </TouchableOpacity>
            {item.status === 'PENDING' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                <Ionicons name="lock-closed" size={12} color="#92400E" />
                <Text style={{ fontSize: 9, fontFamily: typography.fontBold, color: '#92400E' }}>LOCKED</Text>
              </View>
            ) : (
              <>
                <TouchableOpacity onPress={() => onEdit(item)}>
                  <Ionicons name="create-outline" size={18} color="#94a3b8" />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => onDelete(item)}>
                  <Ionicons name="trash-outline" size={18} color="#cbd5e1" />
                </TouchableOpacity>
              </>
            )}
          </View>
          <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={16} color={colors.textMuted} />
        </View>
      </TouchableOpacity>

      {/* Expanded Content: Certificates */}
      {expanded && (
        <View style={styles.expandedContent}>
          <View style={styles.expandedDivider} />
          <View style={styles.certHeaderRow}>
            <Text style={styles.certTitle}>CERTIFICATES ({certs.length})</Text>
            <TouchableOpacity style={styles.addCertBtn} onPress={() => onAddCert(item)}>
              <Ionicons name="add" size={14} color="#fff" />
              <Text style={styles.addCertBtnText}>Add Certificate</Text>
            </TouchableOpacity>
          </View>

          {certs.length === 0 ? (
            <View style={styles.emptyCert}>
              <Ionicons name="document-text-outline" size={32} color="#e2e8f0" />
              <Text style={styles.emptyCertText}>No certificates yet</Text>
              <TouchableOpacity onPress={() => onAddCert(item)}>
                <Text style={styles.emptyCertAction}>Add first certificate</Text>
              </TouchableOpacity>
            </View>
          ) : (
            certs.map((c, i) => (
              <View key={c.id || i} style={styles.certItem}>
                <View style={styles.certIconWrap}>
                   <Ionicons name="document-outline" size={14} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.certName}>{c.type?.replace(/_/g, ' ')}</Text>
                  <Text style={styles.certDates}>{fmt(c.validFrom)} - {fmt(c.validTo)}</Text>
                </View>
                <Badge status={c.status} validTo={c.validTo} />
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
};

// ── Modals ───────────────────────────────────────────────────────────────────

function StaffModal({ visible, onClose, onSuccess, editing }) {
  const [form, setForm] = useState({ fullName: '', designation: '', empCode: '', email: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (editing) {
      setForm({
        fullName: editing.fullName || '',
        designation: editing.designation || '',
        empCode: editing.empCode || '',
        email: editing.user?.email || ''
      });
    } else {
      setForm({ fullName: '', designation: '', empCode: '', email: '' });
    }
  }, [editing, visible]);

  const handleSave = async () => {
    if (!form.fullName || !form.designation) {
      Alert.alert('Error', 'Full name and designation are required.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await entityAPI.updateStaff(editing.id, form);
      } else {
        await entityAPI.createStaff(form);
      }
      onSuccess();
      onClose();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to save staff.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalSheet}>
          <View style={styles.modalHead}>
            <Text style={styles.modalTitle}>{editing ? 'Edit Staff' : 'Add New Staff'}</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} /></TouchableOpacity>
          </View>
          <ScrollView style={{ padding: 20 }}>
            <Text style={styles.fieldLabel}>FULL NAME *</Text>
            <TextInput style={styles.input} value={form.fullName} onChangeText={v => setForm({ ...form, fullName: v })} placeholder="John Doe" />
            
            <Text style={styles.fieldLabel}>DESIGNATION *</Text>
            <TextInput style={styles.input} value={form.designation} onChangeText={v => setForm({ ...form, designation: v })} placeholder="Supervisor" />
            
            <Text style={styles.fieldLabel}>EMPLOYEE CODE</Text>
            <TextInput style={styles.input} value={form.empCode} onChangeText={v => setForm({ ...form, empCode: v })} placeholder="EMP001" />
            
            {!editing && (
              <>
                <Text style={styles.fieldLabel}>EMAIL (for login)</Text>
                <TextInput style={styles.input} value={form.email} onChangeText={v => setForm({ ...form, email: v })} placeholder="john@example.com" autoCapitalize="none" keyboardType="email-address" />
              </>
            )}

            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>{editing ? 'Update' : 'Add Staff'}</Text>}
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function CertModal({ visible, onClose, onSuccess, staffMember }) {
  const [form, setForm] = useState({ type: '', validFrom: '', validTo: '' });
  const [saving, setSaving] = useState(false);
  const [certTypes, setCertTypes] = useState([]);
  const [showDatePicker, setShowDatePicker] = useState({ visible: false, mode: 'date', field: null });

  useEffect(() => {
    authAPI.getPublicCertificateTypes({ applicableTo: 'STAFF' })
      .then(res => {
        const types = res.data?.data || [];
        setCertTypes(types.map(t => t.name));
      })
      .catch(err => console.warn('Failed to load cert types', err.message));
  }, []);

  const handleSave = async () => {
    if (!form.type || !form.validTo) {
      Alert.alert('Error', 'Type and valid until are required.');
      return;
    }
    setSaving(true);
    try {
      await entityAPI.createCertificate({ ...form, staffId: staffMember.id });
      onSuccess();
      onClose();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to add certificate.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHead}>
            <Text style={styles.modalTitle}>Add Certificate</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} /></TouchableOpacity>
          </View>
          <ScrollView style={{ padding: 20 }}>
            <Text style={styles.fieldLabel}>CERTIFICATE TYPE *</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
               {certTypes.map(t => (
                 <TouchableOpacity 
                   key={t} 
                   style={[styles.typeChip, form.type === t && styles.typeChipActive]}
                   onPress={() => setForm({...form, type: t})}
                 >
                   <Text style={[styles.typeChipText, form.type === t && styles.typeChipTextActive]}>{t.replace(/_/g, ' ')}</Text>
                 </TouchableOpacity>
               ))}
            </View>

            <Text style={styles.fieldLabel}>VALID FROM</Text>
            <TouchableOpacity style={styles.input} onPress={() => setShowDatePicker({ visible: true, mode: 'date', field: 'validFrom' })}>
               <Text style={{ color: form.validFrom ? colors.text : '#94a3b8', fontSize: 14 }}>{form.validFrom || 'YYYY-MM-DD'}</Text>
            </TouchableOpacity>

            <Text style={styles.fieldLabel}>VALID UNTIL *</Text>
            <TouchableOpacity style={styles.input} onPress={() => setShowDatePicker({ visible: true, mode: 'date', field: 'validTo' })}>
               <Text style={{ color: form.validTo ? colors.text : '#94a3b8', fontSize: 14 }}>{form.validTo || 'YYYY-MM-DD'}</Text>
            </TouchableOpacity>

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

            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Add Certificate</Text>}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ── Main Screen ──────────────────────────────────────────────────────────────
export default function EntityStaffListScreen({ navigation }) {
  const { user, logout } = useAuth();
  const [staff, setStaff] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  // Modals state
  const [staffModal, setStaffModal] = useState(false);
  const [certModal, setCertModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [selectedStaff, setSelectedStaff] = useState(null);

  const fetchStaff = useCallback(async () => {
    try {
      const res = await entityAPI.getStaff();
      const data = res.data.data ?? res.data.staff ?? res.data ?? [];
      setStaff(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchStaff(); }, [fetchStaff]);

  useEffect(() => {
    const q = search.toLowerCase();
    setFiltered(staff.filter(s =>
      s.fullName?.toLowerCase().includes(q) ||
      s.name?.toLowerCase().includes(q) ||
      s.designation?.toLowerCase().includes(q)
    ));
  }, [search, staff]);

  const onRefresh = () => { setRefreshing(true); fetchStaff(); };

  const handleDelete = (s) => {
    Alert.alert('Delete Staff', `Are you sure you want to delete ${s.fullName}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await entityAPI.deleteStaff(s.id);
          fetchStaff();
        } catch (err) {
          Alert.alert('Error', err.response?.data?.message || 'Failed to delete.');
        }
      }}
    ]);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <Text style={styles.topBarTitle}>My Staff</Text>
        <TouchableOpacity style={styles.signOutBtn} onPress={logout}>
          <Ionicons name="log-out-outline" size={14} color="#64748b" />
          <Text style={styles.signOutText}>Sign out</Text>
        </TouchableOpacity>
      </View>

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Staff Management</Text>
          <Text style={styles.headerSubtitle}>Manage your personnel and their certificates</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
           <Text style={styles.totalTxt}>Total: {staff.length}</Text>
           <View style={{ flexDirection: 'row', gap: 8 }}>

             <TouchableOpacity style={styles.addBtn} onPress={() => { setEditingStaff(null); setStaffModal(true); }}>
               <Ionicons name="add" size={14} color="#fff" />
               <Text style={styles.btnText}>Add Staff</Text>
             </TouchableOpacity>
           </View>
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchRow}>
         <Ionicons name="search-outline" size={18} color={colors.textMuted} />
         <TextInput 
           style={styles.searchInput} 
           placeholder="Search by name, designation, email..." 
           value={search}
           onChangeText={setSearch}
           placeholderTextColor={colors.textMuted}
         />
      </View>

      {/* List */}
      <FlatList
        data={filtered}
        keyExtractor={item => item.id?.toString()}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={<EmptyState icon="people-outline" title="No staff members found" />}
        renderItem={({ item }) => (
          <StaffCard 
            item={item} 
            expanded={expandedId === item.id}
            onToggle={() => setExpandedId(expandedId === item.id ? null : item.id)}
            onView={(s) => navigation.navigate('EntityStaffDetail', { staffId: s.id })}
            onEdit={(s) => { setEditingStaff(s); setStaffModal(true); }}
            onDelete={handleDelete}
            onAddCert={(s) => { setSelectedStaff(s); setCertModal(true); }}
          />
        )}
      />

      <StaffModal visible={staffModal} onClose={() => setStaffModal(false)} onSuccess={fetchStaff} editing={editingStaff} />
      <CertModal visible={certModal} onClose={() => setCertModal(false)} onSuccess={fetchStaff} staffMember={selectedStaff} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  topBarTitle: { fontSize: 18, fontFamily: typography.fontBold, color: colors.text },
  signOutBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#f1f5f9' },
  signOutText: { fontSize: 12, fontFamily: typography.fontMedium, color: '#64748b' },
  header: { flexDirection: 'row', justifyContent: 'space-between', padding: 20, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  headerTitle: { fontSize: typography.xl, fontFamily: typography.fontBold, color: colors.text },
  headerSubtitle: { fontSize: 11, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },
  totalTxt: { fontSize: 10, fontFamily: typography.fontBold, color: colors.text },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#10b981', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#1e293b', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnText: { fontSize: 11, fontFamily: typography.fontSemiBold, color: '#fff' },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', marginHorizontal: 20, marginVertical: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#f1f5f9' },
  searchInput: { flex: 1, fontSize: 13, fontFamily: typography.fontRegular, color: colors.text },

  list: { padding: 20, paddingTop: 0 },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#f1f5f9', marginBottom: 12, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontFamily: typography.fontBold, color: colors.primary },
  name: { fontSize: 14, fontFamily: typography.fontSemiBold, color: colors.text },
  sub: { fontSize: 11, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },
  code: { fontSize: 9, fontFamily: typography.fontMedium, color: colors.primary, marginTop: 2 },
  
  expiredBadge: { backgroundColor: '#FEE2E2', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  expiredBadgeText: { fontSize: 8, fontFamily: typography.fontBold, color: '#991B1B' },

  expandedContent: { padding: 16, paddingTop: 0 },
  expandedDivider: { height: 1, backgroundColor: '#f8fafc', marginBottom: 12 },
  certHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  certTitle: { fontSize: 10, fontFamily: typography.fontBold, color: colors.textMuted },
  addCertBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#1e293b', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  addCertBtnText: { fontSize: 9, fontFamily: typography.fontSemiBold, color: '#fff' },

  emptyCert: { alignItems: 'center', padding: 20, backgroundColor: '#fcfdfe', borderRadius: 10, borderStyle: 'dashed', borderWidth: 1, borderColor: '#e2e8f0' },
  emptyCertText: { fontSize: 11, fontFamily: typography.fontRegular, color: '#94a3b8', marginTop: 8 },
  emptyCertAction: { fontSize: 11, fontFamily: typography.fontSemiBold, color: colors.primary, marginTop: 4 },

  certItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  certIconWrap: { width: 24, height: 24, borderRadius: 6, backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center' },
  certName: { fontSize: 12, fontFamily: typography.fontSemiBold, color: colors.text },
  certDates: { fontSize: 10, fontFamily: typography.fontRegular, color: colors.textMuted, marginTop: 2 },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, minHeight: '60%', maxHeight: '90%' },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalTitle: { fontSize: 18, fontFamily: typography.fontBold, color: colors.text },
  fieldLabel: { fontSize: 10, fontFamily: typography.fontBold, color: '#94a3b8', letterSpacing: 1, marginTop: 16, marginBottom: 8 },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 12, fontSize: 14 },
  saveBtn: { backgroundColor: colors.primary, padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 24, marginBottom: 40 },
  saveBtnText: { fontSize: 14, fontFamily: typography.fontBold, color: '#fff' },
  
  typeChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  typeChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  typeChipText: { fontSize: 11, fontFamily: typography.fontMedium, color: '#64748b' },
  typeChipTextActive: { color: '#fff' }
});
