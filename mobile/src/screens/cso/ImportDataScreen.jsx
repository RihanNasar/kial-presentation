import React, { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Alert, ActivityIndicator, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { adminAPI } from '../../services/api';

const IMPORT_TYPES = [
  { id: 'entities', title: 'Import Entities', sub: 'Import security agencies and contractors from Excel', icon: 'business-outline', color: '#f59e0b', requiresEntityCode: false },
  { id: 'kial-staff', title: 'Import KIAL Staff', sub: 'Import KIAL staff members from Excel', icon: 'person-outline', color: '#3b82f6', requiresEntityCode: false },
  { id: 'entity-staff', title: 'Import Entity Staff', sub: 'Import staff members for a specific entity from Excel', icon: 'people-outline', color: '#10b981', requiresEntityCode: true },
];

export default function ImportDataScreen({ navigation }) {
  const [selectedType, setSelectedType] = useState('entities');
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [entityCode, setEntityCode] = useState('');
  const [result, setResult] = useState(null);

  const selectedImportType = IMPORT_TYPES.find(t => t.id === selectedType);

  const handlePickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
      });
      if (!res.canceled) {
        setFile(res.assets[0]);
        setResult(null);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to pick document');
    }
  };

  const handleImport = async () => {
    if (!file) {
      Alert.alert('Error', 'Please select an Excel file to import');
      return;
    }

    if (selectedType === 'entity-staff' && !entityCode.trim()) {
      Alert.alert('Error', 'Please enter the Entity Code for entity staff import');
      return;
    }

    setImporting(true);
    setResult(null);
    try {
      const formData = new FormData();
      formData.append('file', {
        uri: file.uri,
        name: file.name,
        type: file.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      let response;
      if (selectedType === 'entities') {
        response = await adminAPI.importEntities(formData);
      } else if (selectedType === 'kial-staff') {
        response = await adminAPI.importKialStaff(formData);
      } else if (selectedType === 'entity-staff') {
        response = await adminAPI.importEntityStaff(entityCode.trim(), formData);
      }

      const data = response.data?.data || {};
      setResult({
        success: true,
        successCount: data.successCount || 0,
        errorCount: data.errorCount || 0,
        errors: data.errors || [],
        message: response.data?.message || 'Import complete',
      });
      setFile(null);
      setEntityCode('');
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Check file format and try again.';
      setResult({ success: false, message: msg });
    } finally {
      setImporting(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setSelectedType('entities');
    setEntityCode('');
    setResult(null);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Import Data</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* Result Banner */}
        {result && (
          <View style={[styles.resultBanner, { backgroundColor: result.success ? '#ecfdf5' : '#fef2f2', borderColor: result.success ? '#a7f3d0' : '#fecaca' }]}>
            <Ionicons
              name={result.success ? 'checkmark-circle' : 'close-circle'}
              size={22}
              color={result.success ? '#059669' : '#dc2626'}
            />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={[styles.resultTitle, { color: result.success ? '#065f46' : '#991b1b' }]}>
                {result.success ? 'Import Successful' : 'Import Failed'}
              </Text>
              <Text style={[styles.resultSub, { color: result.success ? '#047857' : '#b91c1c' }]}>
                {result.success
                  ? `${result.successCount} record(s) imported. ${result.errorCount > 0 ? `${result.errorCount} row(s) had errors.` : ''}`
                  : result.message}
              </Text>
            </View>
          </View>
        )}

        {/* Main Card */}
        <View style={styles.mainCard}>
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Bulk Import</Text>
              <Text style={styles.cardSub}>Upload entities and staff from Excel files</Text>
            </View>
            <View style={styles.supportedBadge}>
              <Ionicons name="document-text-outline" size={14} color="#059669" />
              <Text style={styles.supportedText}>.xlsx / .xls</Text>
            </View>
          </View>

          {/* Select Import Type */}
          <Text style={styles.sectionLabel}>Import Type</Text>
          {IMPORT_TYPES.map((type) => {
            const isSelected = selectedType === type.id;
            return (
              <TouchableOpacity
                key={type.id}
                style={[styles.typeRow, isSelected && { borderColor: type.color, backgroundColor: type.color + '08' }]}
                onPress={() => { setSelectedType(type.id); setResult(null); }}
                activeOpacity={0.7}
              >
                <View style={[styles.typeIcon, { backgroundColor: type.color + '20' }]}>
                  <Ionicons name={type.icon} size={20} color={type.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.typeTitle, isSelected && { color: type.color }]}>{type.title}</Text>
                  <Text style={styles.typeSub}>{type.sub}</Text>
                </View>
                {isSelected && <Ionicons name="checkmark-circle" size={20} color={type.color} />}
              </TouchableOpacity>
            );
          })}

          {/* Entity Code Input (only for entity-staff) */}
          {selectedImportType?.requiresEntityCode && (
            <View style={styles.fieldWrapper}>
              <Text style={styles.fieldLabel}>ENTITY CODE *</Text>
              <TextInput
                style={styles.input}
                value={entityCode}
                onChangeText={setEntityCode}
                placeholder="e.g. k001"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
              />
              <Text style={styles.fieldHint}>The entity code is visible on the Entities page (e.g. k001)</Text>
            </View>
          )}

          {/* Upload File Area */}
          <Text style={styles.sectionLabel}>Upload File</Text>
          <TouchableOpacity style={styles.dropZone} onPress={handlePickDocument} activeOpacity={0.7}>
            <View style={styles.uploadIconWrap}>
              <Ionicons name="cloud-upload-outline" size={32} color={colors.primary || '#1e293b'} />
            </View>
            <TouchableOpacity style={styles.chooseFileBtn} onPress={handlePickDocument}>
              <Text style={styles.chooseFileText}>Choose File</Text>
            </TouchableOpacity>
            <Text style={styles.fileName}>
              {file ? file.name : 'No file selected'}
            </Text>
            <Text style={styles.fileHint}>Supported: .xlsx, .xls</Text>
          </TouchableOpacity>

          {/* Important Note */}
          <View style={styles.alertBox}>
            <Ionicons name="information-circle" size={20} color="#92400e" />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.alertTitle}>Important</Text>
              <Text style={styles.alertDesc}>
                Ensure your Excel file uses the correct column headers. Invalid rows will be skipped and reported.
              </Text>
            </View>
          </View>

          {/* Action Buttons */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.resetBtn} onPress={handleReset}>
              <Text style={styles.resetText}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.importBtn, (!file || importing) && { opacity: 0.5 }]}
              onPress={handleImport}
              disabled={!file || importing}
            >
              {importing ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
                  <Text style={styles.importText}>Import Data</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  topHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 15, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  backBtn: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f5f9' },
  headerTitle: { fontSize: 20, fontFamily: typography.fontBold, color: '#0f172a' },

  content: { padding: 16, gap: 12 },

  resultBanner: { flexDirection: 'row', alignItems: 'flex-start', borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 4 },
  resultTitle: { fontSize: 14, fontFamily: typography.fontBold, marginBottom: 2 },
  resultSub: { fontSize: 12, fontFamily: typography.fontRegular, lineHeight: 18 },

  mainCard: { backgroundColor: '#fff', borderRadius: 24, padding: 24, elevation: 2, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },

  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  cardTitle: { fontSize: 22, fontFamily: typography.fontBold, color: '#0f172a' },
  cardSub: { fontSize: 13, fontFamily: typography.fontRegular, color: '#94a3b8', marginTop: 2 },
  supportedBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#ecfdf5', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  supportedText: { fontSize: 11, fontFamily: typography.fontBold, color: '#059669' },

  sectionLabel: { fontSize: 15, fontFamily: typography.fontBold, color: '#0f172a', marginBottom: 12, marginTop: 8 },

  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 14, borderWidth: 1.5, borderColor: '#e2e8f0', marginBottom: 10, backgroundColor: '#fff' },
  typeIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  typeTitle: { fontSize: 14, fontFamily: typography.fontBold, color: '#0f172a', marginBottom: 2 },
  typeSub: { fontSize: 11, fontFamily: typography.fontRegular, color: '#94a3b8', lineHeight: 15 },

  fieldWrapper: { marginTop: 16, marginBottom: 8 },
  fieldLabel: { fontSize: 11, fontFamily: typography.fontBold, color: '#64748b', letterSpacing: 0.8, marginBottom: 8 },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, fontSize: 14, fontFamily: typography.fontRegular, color: '#0f172a' },
  fieldHint: { fontSize: 11, fontFamily: typography.fontRegular, color: '#94a3b8', marginTop: 6 },

  dropZone: { borderStyle: 'dashed', borderWidth: 2, borderColor: '#cbd5e1', borderRadius: 20, padding: 36, alignItems: 'center', backgroundColor: '#fcfdfe', marginBottom: 20 },
  uploadIconWrap: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  chooseFileBtn: { backgroundColor: '#1e293b', paddingHorizontal: 24, paddingVertical: 11, borderRadius: 12, marginBottom: 10 },
  chooseFileText: { fontSize: 14, fontFamily: typography.fontBold, color: '#fff' },
  fileName: { fontSize: 13, fontFamily: typography.fontBold, color: '#0f172a', marginBottom: 6, textAlign: 'center' },
  fileHint: { fontSize: 11, fontFamily: typography.fontRegular, color: '#94a3b8', textAlign: 'center' },

  alertBox: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#fffbeb', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#fef3c7', marginBottom: 24 },
  alertTitle: { fontSize: 13, fontFamily: typography.fontBold, color: '#92400e', marginBottom: 2 },
  alertDesc: { fontSize: 12, fontFamily: typography.fontRegular, color: '#b45309', lineHeight: 17 },

  footer: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  resetBtn: { paddingHorizontal: 20, paddingVertical: 13, borderRadius: 12, backgroundColor: '#f1f5f9' },
  resetText: { fontSize: 14, fontFamily: typography.fontBold, color: '#64748b' },
  importBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#1e293b', paddingHorizontal: 22, paddingVertical: 13, borderRadius: 12, minWidth: 140, justifyContent: 'center' },
  importText: { fontSize: 14, fontFamily: typography.fontBold, color: '#fff' },
});
