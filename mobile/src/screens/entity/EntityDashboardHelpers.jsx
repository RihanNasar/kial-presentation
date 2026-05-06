import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal,
  TextInput, Alert, ActivityIndicator, ScrollView,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import api, { authAPI } from '../../services/api';

// ── Helpers ───────────────────────────────────────────────────────────────────
export const fmt = (d) => {
  if (!d) return 'N/A';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
export const daysLeft = (v) => {
  if (!v) return null;
  return Math.ceil((new Date(v) - new Date()) / 86400000);
};

// ── Status Badge ──────────────────────────────────────────────────────────────
export const Badge = ({ status, validTo }) => {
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


// ── Request Certificate Modal ─────────────────────────────────────────────────
export function RequestCertModal({ visible, onClose, onSuccess, editing }) {
  const blank = { type: '', issuedDate: '', validFrom: '', validTo: '', docUrl: '' };
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState({ visible: false, mode: 'date', field: null });
  const [certTypes, setCertTypes] = useState([]);

  useEffect(() => {
    authAPI.getPublicCertificateTypes({ applicableTo: 'ENTITY' })
      .then(res => {
        const types = res.data?.data || [];
        setCertTypes(types.map(t => t.name));
      })
      .catch(err => console.warn('Failed to load certificate types', err.message));
  }, []);

  useEffect(() => {
    setForm(editing ? {
      type: editing.type || '',
      issuedDate: editing.issuedDate?.slice(0,10) || '',
      validFrom: editing.validFrom?.slice(0,10) || '',
      validTo: editing.validTo?.slice(0,10) || '',
      docUrl: editing.docUrl || '',
    } : blank);
  }, [editing, visible]);

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const handleSave = async () => {
    if (!form.type || !form.validTo) {
      Alert.alert('Required', 'Please select a type and expiry date.'); return;
    }
    setSaving(true);
    try {
      const payload = { type: form.type, validFrom: form.validFrom||undefined, validTo: form.validTo, issuedDate: form.issuedDate||undefined, docUrl: form.docUrl||undefined };
      if (editing) {
        await api.put(`/entity/entity-certificates/${editing.id}`, payload);
      } else {
        await api.post('/entity/entity-certificates', payload);
      }
      Alert.alert('Submitted', 'Certificate request submitted for CSO approval.');
      onSuccess(); onClose();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Could not save.');
    } finally { setSaving(false); }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':'height'} style={{flex:1}}>
        <View style={ms.overlay}>
          <View style={ms.sheet}>
            <View style={ms.pill}/>
            <View style={ms.head}>
              <Text style={ms.title}>{editing?'Edit Certificate':'Request Certificate'}</Text>
              <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={colors.text}/></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={ms.body} showsVerticalScrollIndicator={false}>
              <Text style={ms.label}>CERTIFICATE TYPE *</Text>
              <TouchableOpacity style={ms.select} onPress={()=>setShowTypes(true)}>
                <Text style={[ms.selectTxt, !form.type&&{color:colors.textMuted}]}>{form.type?form.type.replace(/_/g,' '):'Select type...'}</Text>
                <Ionicons name="chevron-down" size={16} color={colors.textMuted}/>
              </TouchableOpacity>
              {['issuedDate','validFrom','validTo'].map(k=>(
                <View key={k}>
                  <Text style={ms.label}>{k==='issuedDate'?'ISSUED ON':k==='validFrom'?'VALID FROM':'VALID UNTIL *'}</Text>
                  <TouchableOpacity style={ms.input} onPress={() => setShowDatePicker({ visible: true, mode: 'date', field: k })}>
                    <Text style={{ color: form[k] ? colors.text : colors.textMuted, marginTop: 14 }}>{form[k] || 'YYYY-MM-DD'}</Text>
                  </TouchableOpacity>
                </View>
              ))}
              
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
              
              <Text style={ms.label}>DOCUMENT URL (optional)</Text>
              <TextInput style={ms.input} value={form.docUrl} onChangeText={v=>set('docUrl',v)} placeholder="https://..." placeholderTextColor={colors.textMuted} autoCapitalize="none"/>
              <TouchableOpacity style={[ms.saveBtn,saving&&{opacity:0.7}]} onPress={handleSave} disabled={saving}>
                {saving?<ActivityIndicator color="#fff"/>:<><Ionicons name="save-outline" size={18} color="#fff"/><Text style={ms.saveTxt}>{editing?'Save Changes':'Submit for Approval'}</Text></>}
              </TouchableOpacity>
              <Text style={ms.note}>Certificates require CSO approval before becoming active.</Text>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
      <Modal visible={showTypes} transparent animationType="fade">
        <TouchableOpacity style={ms.typeBg} activeOpacity={1} onPress={()=>setShowTypes(false)}>
          <View style={ms.typeSheet}>
            <Text style={ms.typeTitle}>Select Type</Text>
            {certTypes.map(t=>(
              <TouchableOpacity key={t} style={[ms.typeRow,form.type===t&&{backgroundColor:colors.primaryLight}]} onPress={()=>{set('type',t);setShowTypes(false);}}>
                <Text style={[ms.typeRowTxt,form.type===t&&{color:colors.primary}]}>{t.replace(/_/g,' ')}</Text>
                {form.type===t&&<Ionicons name="checkmark" size={16} color={colors.primary}/>}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </Modal>
  );
}

const ms = StyleSheet.create({
  overlay:{flex:1,backgroundColor:'rgba(0,0,0,0.45)',justifyContent:'flex-end'},
  sheet:{backgroundColor:'#fff',borderTopLeftRadius:22,borderTopRightRadius:22,maxHeight:'90%'},
  pill:{width:34,height:4,borderRadius:2,backgroundColor:'#e2e8f0',alignSelf:'center',marginTop:10,marginBottom:4},
  head:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:20,paddingVertical:14,borderBottomWidth:1,borderBottomColor:'#f1f5f9'},
  title:{fontSize:typography.lg,fontFamily:typography.fontBold,color:colors.text},
  body:{padding:20,paddingBottom:40},
  label:{fontSize:9,fontFamily:typography.fontMedium,color:'#94a3b8',letterSpacing:0.8,marginBottom:6,marginTop:14},
  select:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:'#f8fafc',borderWidth:1.5,borderColor:'#e2e8f0',borderRadius:10,paddingHorizontal:14,height:48},
  selectTxt:{fontSize:typography.sm,fontFamily:typography.fontMedium,color:colors.text},
  input:{backgroundColor:'#f8fafc',borderWidth:1.5,borderColor:'#e2e8f0',borderRadius:10,paddingHorizontal:14,height:48,fontSize:typography.sm,fontFamily:typography.fontMedium,color:colors.text},
  saveBtn:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,backgroundColor:colors.primary,borderRadius:10,height:50,marginTop:22},
  saveTxt:{fontSize:typography.sm,fontFamily:typography.fontSemiBold,color:'#fff'},
  note:{fontSize:typography.xs,fontFamily:typography.fontRegular,color:'#94a3b8',textAlign:'center',marginTop:12},
  typeBg:{flex:1,backgroundColor:'rgba(0,0,0,0.35)',justifyContent:'center',paddingHorizontal:28},
  typeSheet:{backgroundColor:'#fff',borderRadius:16,overflow:'hidden'},
  typeTitle:{fontSize:typography.sm,fontFamily:typography.fontBold,color:colors.text,paddingHorizontal:18,paddingVertical:14,borderBottomWidth:1,borderBottomColor:'#f1f5f9'},
  typeRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:18,paddingVertical:13,borderBottomWidth:1,borderBottomColor:'#f8fafc'},
  typeRowTxt:{fontSize:typography.sm,fontFamily:typography.fontMedium,color:'#475569'},
});
