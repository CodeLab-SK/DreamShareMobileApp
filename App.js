import React, { useState, useEffect, useRef } from 'react';
import { 
  StyleSheet, Text, View, TextInput, TouchableOpacity, ScrollView, 
  ActivityIndicator, Alert, SafeAreaView, KeyboardAvoidingView, Platform,
  Animated, Easing
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import axios from 'axios';

const DEFAULT_SERVER = "";

export default function App() {
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER);
  const [configOpen, setConfigOpen] = useState(true); // Open until saved
  
  const [activeTab, setActiveTab] = useState('local'); // 'local' or 'global'
  const [loading, setLoading] = useState(false);

  // Local State
  const [localText, setLocalText] = useState('');
  const [localData, setLocalData] = useState({ texts: [], files: [] });

  // Global State
  const [generatedCodes, setGeneratedCodes] = useState([]);
  const [codeTimer, setCodeTimer] = useState(600);
  const [receiveCode, setReceiveCode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scannerHandled = useRef(false);

  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 800,
      useNativeDriver: true,
      easing: Easing.out(Easing.exp)
    }).start();
  }, [activeTab]);

  useEffect(() => {
    let timer;
    if (generatedCodes.length && codeTimer > 0) {
      timer = setInterval(() => {
        setCodeTimer(prev => prev - 1);
      }, 1000);
    } else if (codeTimer === 0) {
      setGeneratedCodes([]);
    }
    return () => clearInterval(timer);
  }, [generatedCodes, codeTimer]);

  const copyToClipboard = async (text) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'Copied to clipboard!');
  };

  const fetchLocalData = async (silent = false) => {
    if (!serverUrl.trim()) return;
    try {
      if (!silent) setLoading(true);
      const res = await axios.get(`${serverUrl.replace(/\/$/, '')}/api/ip/data`);
      setLocalData(res.data || { texts: [], files: [] });
    } catch (err) {
      console.error(err);
      // Alert.alert('Network Error', 'Could not fetch local data. Check server URL.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!configOpen && activeTab === 'local') {
      fetchLocalData();
      const refreshId = setInterval(() => fetchLocalData(true), 2000);
      return () => clearInterval(refreshId);
    }
  }, [configOpen, activeTab]);

  const shareLocalText = async () => {
    if (!localText.trim()) return;
    try {
      setLoading(true);
      await axios.post(`${serverUrl.replace(/\/$/, '')}/api/ip/text`, { text: localText });
      setLocalText('');
      fetchLocalData();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const deleteLocalText = async (id) => {
    try {
      setLoading(true);
      await axios.delete(`${serverUrl.replace(/\/$/, '')}/api/ip/text/${id}`);
      fetchLocalData();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const deleteLocalFile = async (filename) => {
    try {
      setLoading(true);
      await axios.delete(`${serverUrl.replace(/\/$/, '')}/api/ip/file/${filename}`);
      fetchLocalData();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const pickAndUploadFile = async (type) => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
      if (res.canceled) return;
      const pickedFiles = res.assets;
      if (pickedFiles.reduce((total, file) => total + (file.size || 0), 0) > 4 * 1024 * 1024) {
        Alert.alert('Upload too large', 'Keep the combined upload under 4 MB on Vercel.');
        return;
      }

      const formData = new FormData();
      pickedFiles.forEach((file) => formData.append('files', {
        uri: file.uri,
        name: file.name,
        type: file.mimeType || 'application/octet-stream',
      }));

      setLoading(true);
      if (type === 'local') {
        await axios.post(`${serverUrl.replace(/\/$/, '')}/api/ip/upload`, formData);
        fetchLocalData();
        Alert.alert('Success', `${pickedFiles.length} file(s) shared!`);
      } else if (type === 'global') {
        const response = await axios.post(`${serverUrl.replace(/\/$/, '')}/api/code/upload`, formData);
        setGeneratedCodes(response.data.files || [{ code: response.data.code }]);
        setCodeTimer(600);
      }
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const downloadFile = async (url, desiredName) => {
    try {
      setLoading(true);
      // Clean up name
      const baseUri = FileSystem.documentDirectory || FileSystem.cacheDirectory;
      if (!baseUri) throw new Error('This device has no writable download folder');
      const safeName = desiredName.replace(/[\\/\0]/g, '_');
      const fileUri = `${baseUri}${Date.now()}_${safeName}`;
      
      const downloadRes = await FileSystem.downloadAsync(url, fileUri);
      
      if (downloadRes.status !== 200) {
        throw new Error('File not found or expired');
      }

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(downloadRes.uri);
      } else {
        Alert.alert('Downloaded', `Saved to ${downloadRes.uri}`);
      }
    } catch (err) {
      Alert.alert('Download Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const downloadCode = async (enteredCode = receiveCode) => {
    const code = enteredCode.trim().toUpperCase();
    if (!code) return;
    try {
      const base = serverUrl.replace(/\/$/, '');
      const info = await axios.get(`${base}/api/code/${code}`);
      await downloadFile(`${base}/api/code/download/${code}`, info.data.filename || `download_${code}`);
    } catch (err) {
      Alert.alert('Download Error', err.response?.data?.error || err.message);
    }
  };

  const openQrScanner = async () => {
    if (!cameraPermission?.granted) {
      const result = await requestCameraPermission();
      if (!result.granted) {
        Alert.alert('Camera permission needed', 'Allow camera access to scan a DreamShare download QR code.');
        return;
      }
    }
    scannerHandled.current = false;
    setScannerOpen(true);
  };

  const handleQrScanned = ({ data }) => {
    if (scannerHandled.current) return;
    const raw = String(data || '').trim();
    const urlMatch = raw.match(/\/api\/code\/download\/([A-Z0-9]{6})(?:[?#/]|$)/i);
    const codeMatch = raw.match(/^([A-Z0-9]{6})$/i);
    const code = (urlMatch?.[1] || codeMatch?.[1] || '').toUpperCase();
    if (!code) {
      scannerHandled.current = true;
      setScannerOpen(false);
      Alert.alert('Not a DreamShare code', 'Scan a QR code generated by DreamShare.');
      return;
    }
    scannerHandled.current = true;
    setReceiveCode(code);
    setScannerOpen(false);
    downloadCode(code);
  };

  const removeGlobalFile = async (code) => {
    try {
      await axios.delete(`${serverUrl.replace(/\/$/, '')}/api/code/${code}`);
      setGeneratedCodes((items) => items.filter((item) => item.code !== code));
      Alert.alert('Removed', 'The shared file has been removed.');
    } catch (err) {
      const status = err.response?.status;
      Alert.alert('Could not remove file', err.response?.data?.error || (status ? `Backend returned ${status}. Redeploy the latest backend, then try again.` : err.message));
    }
  };

  const formatTimeMinutes = (seconds) => {
    const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const mm = (Math.floor(seconds / 60) % 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return h === '00' ? `${m}:${s}` : `${h}:${mm}:${s}`;
  };

  return (
    <LinearGradient colors={['#0F2027', '#203A43', '#2C5364']} style={styles.container}>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.logoContainer}>
              <Ionicons name="cloud-upload" size={32} color="#00E5FF" />
              <Text style={styles.logoText}>DreamShare</Text>
            </View>
            <TouchableOpacity onPress={() => setConfigOpen(!configOpen)} style={styles.iconBtn}>
              <Ionicons name="settings-outline" size={24} color="#FFF" />
            </TouchableOpacity>
          </View>

          {/* Config Setup */}
          {configOpen && (
            <View style={styles.configCard}>
              <Text style={styles.configTitle}>Server Connection</Text>
              <Text style={styles.configDesc}>Enter your backend server address (e.g. http://192.168.1.5:4000)</Text>
              <TextInput
                style={styles.input}
                value={serverUrl}
                onChangeText={setServerUrl}
                keyboardType="url"
                autoCapitalize="none"
              />
              <TouchableOpacity style={styles.btnPrimary} onPress={() => { setConfigOpen(false); fetchLocalData(); }}>
                <Text style={styles.btnText}>Connect</Text>
              </TouchableOpacity>
            </View>
          )}

          {!configOpen && (
            <>
              {/* Tabs */}
              <View style={styles.tabContainer}>
                <TouchableOpacity 
                  style={[styles.tab, activeTab === 'local' && styles.tabActive]}
                  onPress={() => setActiveTab('local')}
                >
                  <Ionicons name="wifi" size={20} color={activeTab === 'local' ? '#00E5FF' : '#A0AEC0'} />
                  <Text style={[styles.tabText, activeTab === 'local' && styles.tabTextActive]}>Shared Board</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={[styles.tab, activeTab === 'global' && styles.tabActive]}
                  onPress={() => setActiveTab('global')}
                >
                  <Ionicons name="globe" size={20} color={activeTab === 'global' ? '#00E5FF' : '#A0AEC0'} />
                  <Text style={[styles.tabText, activeTab === 'global' && styles.tabTextActive]}>Global Code</Text>
                </TouchableOpacity>
              </View>

              <Animated.ScrollView 
                style={{ flex: 1, opacity: fadeAnim }} 
                contentContainerStyle={{ padding: 20, paddingBottom: 100 }}
              >
                
                {/* LOCAL TAB */}
                {activeTab === 'local' && (
                  <View>
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Share on Shared Board</Text>
                      <View style={styles.shareRow}>
                        <TextInput
                          style={[styles.input, { flex: 1, marginBottom: 0, marginRight: 10 }]}
                          placeholder="Type text to share..."
                          placeholderTextColor="#718096"
                          value={localText}
                          onChangeText={setLocalText}
                        />
                        <TouchableOpacity style={styles.btnIconPrimary} onPress={shareLocalText}>
                          <Ionicons name="send" size={20} color="#000" />
                        </TouchableOpacity>
                      </View>
                      
                      <View style={{ marginVertical: 15, alignItems: 'center' }}>
                        <Text style={{ color: '#A0AEC0', fontSize: 12, fontWeight: '600' }}>OR</Text>
                      </View>

                      <TouchableOpacity style={styles.btnUpload} onPress={() => pickAndUploadFile('local')}>
                        <Ionicons name="document-text" size={24} color="#00E5FF" />
                        <Text style={styles.btnUploadText}>Select & Share Files</Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.sectionHeader}>
                      <Text style={styles.sectionTitle}>Network Items</Text>
                      <TouchableOpacity onPress={fetchLocalData} style={{ padding: 5 }}>
                        <Ionicons name="refresh" size={20} color="#00E5FF" />
                      </TouchableOpacity>
                    </View>

                    {/* Texts */}
                    {localData.texts.map(t => (
                      <View key={t.id} style={styles.itemCard}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemType}>TEXT</Text>
                          <Text style={styles.itemValue}>{t.text}</Text>
                        </View>
                        <View style={styles.itemActions}>
                          <TouchableOpacity style={styles.actionBtn} onPress={() => copyToClipboard(t.text)}>
                            <Ionicons name="copy-outline" size={20} color="#E2E8F0" />
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.actionBtn} onPress={() => deleteLocalText(t.id)}>
                            <Ionicons name="trash-outline" size={20} color="#FF5252" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}

                    {/* Files */}
                    {localData.files.map(f => (
                      <View key={f.id} style={styles.itemCard}>
                        <View style={{ flex: 1, marginRight: 10 }}>
                          <Text style={styles.itemType}>FILE</Text>
                          <Text style={styles.itemValue} numberOfLines={1}>{f.originalname}</Text>
                          <Text style={styles.itemSub}>{(f.size / 1024).toFixed(1)} KB</Text>
                        </View>
                        <View style={styles.itemActions}>
                          <TouchableOpacity style={styles.actionBtn} onPress={() => downloadFile(`${serverUrl}/api/ip/download/${f.filename}`, f.originalname)}>
                            <Ionicons name="download-outline" size={20} color="#00E5FF" />
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.actionBtn} onPress={() => deleteLocalFile(f.filename)}>
                            <Ionicons name="trash-outline" size={20} color="#FF5252" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}

                    {localData.texts.length === 0 && localData.files.length === 0 && (
                      <View style={{ alignItems: 'center', marginTop: 30 }}>
                        <Ionicons name="folder-open-outline" size={48} color="#4A5568" />
                        <Text style={{ color: '#A0AEC0', marginTop: 10 }}>No items on this network</Text>
                      </View>
                    )}
                  </View>
                )}

                {/* GLOBAL TAB */}
                {activeTab === 'global' && (
                  <View>
                    <View style={styles.card}>
                          <Text style={styles.cardTitle}>Share Anywhere via Code (10 min)</Text>
                      <TouchableOpacity style={styles.btnUpload} onPress={() => pickAndUploadFile('global')}>
                        <Ionicons name="planet" size={24} color="#B388FF" />
                        <Text style={[styles.btnUploadText, { color: '#B388FF' }]}>Upload Files to Get Codes</Text>
                      </TouchableOpacity>

                      {generatedCodes.length > 0 && (
                        <View style={styles.codeResult}>
                          <Text style={{ color: '#E2E8F0', marginBottom: 5 }}>Your file codes:</Text>
                          {generatedCodes.map((item) => (
                            <View style={styles.codeBox} key={item.code}>
                              <Text style={styles.theCode}>{item.originalname ? `${item.originalname}: ` : ''}{item.code}</Text>
                              <TouchableOpacity onPress={() => copyToClipboard(item.code)}>
                                <Ionicons name="copy" size={24} color="#FFF" />
                              </TouchableOpacity>
                              <TouchableOpacity onPress={() => removeGlobalFile(item.code)} style={{ marginLeft: 14 }}>
                                <Ionicons name="trash-outline" size={24} color="#FF6B6B" />
                              </TouchableOpacity>
                            </View>
                          ))}
                          <Text style={styles.timerStr}>Expires in: {formatTimeMinutes(codeTimer)}</Text>
                        </View>
                      )}
                    </View>

                    <View style={[styles.card, { marginTop: 20 }]}>
                      <Text style={styles.cardTitle}>Receive File</Text>
                      <Text style={{ color: '#A0AEC0', marginBottom: 15, fontSize: 13 }}>Enter a code or scan its QR to download</Text>
                      <View style={styles.shareRow}>
                        <TextInput
                          style={[styles.input, { flex: 1, marginBottom: 0, marginRight: 10, textAlign: 'center', fontSize: 18, letterSpacing: 3, textTransform: 'uppercase' }]}
                          placeholder="CODE"
                          placeholderTextColor="#718096"
                          maxLength={6}
                          autoCapitalize="characters"
                          value={receiveCode}
                          onChangeText={setReceiveCode}
                        />
                        <TouchableOpacity 
                          style={[styles.btnIconPrimary, { backgroundColor: '#B388FF' }]} 
                          onPress={downloadCode}
                        >
                          <Ionicons name="download" size={20} color="#000" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.btnIconPrimary, { backgroundColor: '#00E5FF', marginLeft: 8 }]}
                          onPress={openQrScanner}
                          accessibilityLabel="Scan download QR code"
                        >
                          <Ionicons name="scan" size={20} color="#000" />
                        </TouchableOpacity>
                      </View>
                      {scannerOpen && (
                        <View style={{ marginTop: 16, overflow: 'hidden', borderRadius: 14 }}>
                          <CameraView
                            style={{ height: 280, width: '100%' }}
                            facing="back"
                            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                            onBarcodeScanned={handleQrScanned}
                          />
                          <TouchableOpacity style={[styles.btnPrimary, { marginTop: 10 }]} onPress={() => setScannerOpen(false)}>
                            <Text style={styles.btnText}>Cancel scanning</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>
                )}
                
              </Animated.ScrollView>
            </>
          )}
          
          {/* Overlay Loading */}
          {loading && (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#00E5FF" />
            </View>
          )}

        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 15,
  },
  logoContainer: { flexDirection: 'row', alignItems: 'center' },
  logoText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#FFF',
    marginLeft: 8,
    letterSpacing: 0.5,
  },
  iconBtn: { padding: 5 },
  
  configCard: {
    margin: 20,
    padding: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  configTitle: { fontSize: 20, fontWeight: 'bold', color: '#FFF', marginBottom: 8 },
  configDesc: { fontSize: 13, color: '#A0AEC0', marginBottom: 20, lineHeight: 20 },
  input: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 12,
    color: '#FFF',
    fontSize: 15,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  btnPrimary: {
    backgroundColor: '#00E5FF',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#00E5FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  btnText: { color: '#000', fontWeight: 'bold', fontSize: 16 },

  tabContainer: {
    flexDirection: 'row',
    marginHorizontal: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    borderRadius: 12,
    padding: 4,
    marginBottom: 10,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
  },
  tabActive: { backgroundColor: 'rgba(255, 255, 255, 0.1)' },
  tabText: { color: '#A0AEC0', fontWeight: '600', marginLeft: 6, fontSize: 14 },
  tabTextActive: { color: '#FFF' },

  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  cardTitle: { fontSize: 18, fontWeight: 'bold', color: '#FFF', marginBottom: 15 },
  
  shareRow: { flexDirection: 'row', alignItems: 'center' },
  btnIconPrimary: {
    backgroundColor: '#00E5FF',
    width: 50,
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  
  btnUpload: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderStyle: 'dashed',
    backgroundColor: 'rgba(255,255,255,0.02)',
  },
  btnUploadText: { color: '#00E5FF', fontWeight: 'bold', marginLeft: 10, fontSize: 15 },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 30,
    marginBottom: 15,
  },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: '#FFF' },

  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.2)',
    padding: 15,
    borderRadius: 15,
    marginBottom: 10,
  },
  itemType: { fontSize: 10, color: '#A0AEC0', fontWeight: 'bold', letterSpacing: 1, marginBottom: 4 },
  itemValue: { color: '#FFF', fontSize: 15, fontWeight: '500' },
  itemSub: { color: '#718096', fontSize: 12, marginTop: 4 },
  itemActions: { flexDirection: 'row' },
  actionBtn: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },

  codeResult: {
    marginTop: 20,
    padding: 15,
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: 12,
    alignItems: 'center',
  },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    marginVertical: 10,
  },
  theCode: {
    color: '#00E5FF',
    fontSize: 28,
    fontWeight: 'bold',
    letterSpacing: 4,
    marginRight: 15,
  },
  timerStr: { color: '#FF5252', fontWeight: 'bold', fontSize: 13 },

  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  }
});
