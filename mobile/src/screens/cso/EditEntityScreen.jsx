import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, StyleSheet, ScrollView, TouchableOpacity,
  KeyboardAvoidingView, Platform, StatusBar, Alert, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { entitiesAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const Field = ({ form, update, label, field, placeholder, keyboardType = 'default', required }) => (
  <View style={styles.fieldGroup}>
    <Text style={styles.label}>{label}{required && <Text style={{ color: colors.danger }}> *</Text>}</Text>
    <TextInput
      style={styles.input}
      value={form[field]}
      onChangeText={val => update(field, val)}
      placeholder={placeholder}
      placeholderTextColor={colors.textMuted}
      keyboardType={keyboardType}
      autoCapitalize={keyboardType === 'email-address' ? 'none' : 'words'}
    />
  </View>
);

export default function EditEntityScreen({ route, navigation }) {
  const { logout } = useAuth();
  const { entity } = route.params;

  const [form, setForm] = useState({
    name: entity.name || '',
    externalEntityCode: entity.externalEntityCode || '',
    category: entity.category || '',
    ascoName: entity.ascoName || '',
    ascoEmail: entity.ascoEmail || '',
    ascoContactNo: entity.ascoContactNo || '',
    kialPocName: entity.kialPocName || '',
    kialPocEmail: entity.kialPocEmail || '',
    kialPocNumber: entity.kialPocNumber || '',
  });

  const [loading, setLoading] = useState(false);

  const update = (field, val) => setForm(prev => ({ ...prev, [field]: val }));

  const handleSubmit = async () => {
    if (!form.name.trim() || !form.ascoEmail.trim()) {
      Alert.alert('Required Fields', 'Entity Name and ASCO Email are required.');
      return;
    }

    setLoading(true);
    try {
      await entitiesAPI.update(entity.id, form);
      Alert.alert('Success', 'Entity updated successfully.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to update entity.';
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={colors.primary} />
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Edit Entity</Text>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <Ionicons name="log-out-outline" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <Text style={styles.sectionLabel}>General Information</Text>
          <Field form={form} update={update} label="Entity Name" field="name" placeholder="e.g. Sample Agency" required />
          <Field form={form} update={update} label="Entity Code" field="externalEntityCode" placeholder="SA-001" />
          <Field form={form} update={update} label="Category" field="category" placeholder="Security" />

          <Text style={styles.sectionLabel}>ASCO Details</Text>
          <Field form={form} update={update} label="ASCO Name" field="ascoName" placeholder="John ASCO" />
          <Field form={form} update={update} label="ASCO Email" field="ascoEmail" placeholder="asco@example.com" keyboardType="email-address" required />
          <Field form={form} update={update} label="ASCO Contact" field="ascoContactNo" placeholder="+91 ..." keyboardType="phone-pad" />

          <Text style={styles.sectionLabel}>KIAL POC</Text>
          <Field form={form} update={update} label="POC Name" field="kialPocName" placeholder="KIAL Manager" />
          <Field form={form} update={update} label="POC Email" field="kialPocEmail" placeholder="poc@kial.com" keyboardType="email-address" />
          <Field form={form} update={update} label="POC Phone" field="kialPocNumber" placeholder="+91 ..." keyboardType="phone-pad" />

          <TouchableOpacity
            style={[styles.submitBtn, loading && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? <ActivityIndicator color={colors.white} /> : (
              <>
                <Ionicons name="save-outline" size={20} color={colors.white} />
                <Text style={styles.submitBtnText}>Save Changes</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: colors.primary },
  backBtn: { padding: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)' },
  headerTitle: { fontSize: typography.lg, fontFamily: typography.fontBold, color: colors.white },
  logoutBtn: { padding: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)' },
  scroll: { flex: 1, backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  content: { padding: 24, paddingBottom: 48 },
  sectionLabel: { fontSize: typography.sm, fontFamily: typography.fontSemiBold, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1, marginTop: 20, marginBottom: 12 },
  fieldGroup: { marginBottom: 16 },
  label: { fontSize: typography.sm, fontFamily: typography.fontMedium, color: colors.textSecondary, marginBottom: 8 },
  input: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, height: 50, fontSize: typography.base, fontFamily: typography.fontRegular, color: colors.text },
  submitBtn: { backgroundColor: colors.primary, borderRadius: 14, height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 24 },
  submitBtnText: { fontSize: typography.md, fontFamily: typography.fontSemiBold, color: colors.white },
});
