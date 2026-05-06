import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../services/api';
import { Alert } from 'react-native';

/**
 * Downloads a file from the given API endpoint and opens the share sheet.
 * @param {string} endpoint - The relative API endpoint (e.g., '/admin/export/staff')
 * @param {string} filename - The name to save the file as (e.g., 'StaffReport.xlsx')
 */
export const downloadAndShareReport = async (endpoint, filename) => {
  try {
    const token = await AsyncStorage.getItem('token');
    
    // Construct the full URL
    const baseUrl = api.defaults.baseURL || 'http://192.168.1.3:5000/api';
    const url = `${baseUrl}${endpoint}`;
    
    // Define the local file URI
    const fileUri = `${FileSystem.documentDirectory}${filename}`;

    // Download the file
    const downloadRes = await FileSystem.downloadAsync(url, fileUri, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error(`Server returned status code: ${downloadRes.status}`);
    }

    // Check if sharing is available
    const isAvailable = await Sharing.isAvailableAsync();
    if (!isAvailable) {
      Alert.alert('Sharing Unavailable', 'Sharing is not available on this device.');
      return;
    }

    // Open share sheet
    await Sharing.shareAsync(downloadRes.uri, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: `Share ${filename}`,
      UTI: 'com.microsoft.excel.xls'
    });

  } catch (error) {
    console.error('Error downloading report:', error);
    Alert.alert('Export Failed', 'An error occurred while generating the report.');
  }
};
