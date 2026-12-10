import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
  Platform,
  Linking,
  AppState,
  Alert,
  Modal,
  Animated,
  Easing,
  Image,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const WIFI_ADMIN_PASSWORD = process.env.EXPO_PUBLIC_SMARTTRASH_ADMIN_PASSWORD || '';
const DEFAULT_PETUGAS_SHIFT = 'Shift 1 - Pagi (07.00 - 15.00)';
const WIFI_DEVICE_URL = 'http://smarttrashbin.local';
const WIFI_PORTAL_URL = 'http://192.168.4.1';
const WIFI_LAST_IP = '192.168.18.250';
const WIFI_DEVICE_ADDRESSES_KEY = 'smarttrash.deviceWifiAddresses';
const WIFI_STATUS_POLL_INTERVAL_MS = 1000;
const WIFI_STATUS_POLL_TIMEOUT_MS = 60000;
const PETUGAS_SHIFT_OPTIONS = [
  DEFAULT_PETUGAS_SHIFT,
  'Shift 2 - Siang (15.00 - 23.00)',
  'Shift 3 - Malam (23.00 - 07.00)',
];
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

function formatError(error) {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const parts = ['message', 'details', 'hint', 'code']
      .map((key) => error[key])
      .filter((value) => typeof value === 'string' && value.trim());
    if (parts.length > 0) return parts.join(' | ');

    const serialized = JSON.stringify(error);
    if (serialized && serialized !== '{}') return serialized;
  }
  return String(error);
}

function encodeBasicAuth(username, password) {
  const value = `${username}:${password}`;
  const encoded = unescape(encodeURIComponent(value));
  let binary = '';
  for (let index = 0; index < encoded.length; index += 1) {
    binary += String.fromCharCode(encoded.charAt(index).charCodeAt(0));
  }
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let index = 0; index < binary.length; index += 3) {
    const first = binary.charCodeAt(index);
    const second = index + 1 < binary.length ? binary.charCodeAt(index + 1) : 0;
    const third = index + 2 < binary.length ? binary.charCodeAt(index + 2) : 0;
    const block = (first << 16) | (second << 8) | third;
    output +=
    alphabet[(block >>> 18) & 63] +
    alphabet[(block >>> 12) & 63] +
    (index + 1 < binary.length ? alphabet[(block >>> 6) & 63] : '=') +
    (index + 2 < binary.length ? alphabet[block & 63] : '=');
  }
  return output;
}

// Konfigurasi Handler Notifikasi agar muncul pop-up & suara
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

function mapSupabaseBin(row, currentBins = []) {
  const fallback = currentBins.find((bin) => bin.id === String(row.id)) || {};
  const rawDepth =
    row.tinggi_tong_cm ??
    fallback.tinggi_tong_cm;
  const rawDistance = Object.prototype.hasOwnProperty.call(row, 'jarak_cm')
    ? row.jarak_cm
    : fallback.jarak_cm;
  const depthCm = Number(rawDepth);
  const distanceCm = Number(rawDistance);
  const hasBinDepth =
    rawDepth !== null &&
    rawDepth !== undefined &&
    String(rawDepth).trim() !== '' &&
    Number.isFinite(depthCm) &&
    depthCm > 0;
  const hasDistanceReading =
    rawDistance !== null &&
    rawDistance !== undefined &&
    String(rawDistance).trim() !== '' &&
    Number.isFinite(distanceCm) &&
    distanceCm >= 0;
  const rawPercentage =
    hasBinDepth && hasDistanceReading
      ? Math.round(((depthCm - distanceCm) / depthCm) * 100)
      : Number(row.persentase ?? fallback.persentase ?? 0);

  return {
    ...fallback,
    ...row,
    id: String(row.id),
    tinggi_tong_cm: rawDepth,
    persentase: Number.isFinite(rawPercentage)
      ? Math.max(0, Math.min(100, rawPercentage))
      : 0,
    hasBinDepth,
    hasDistanceReading,
    lokasi: row.lokasi ?? fallback.lokasi ?? 'Lokasi tidak diketahui',
    petugas: row.petugas ?? fallback.petugas ?? 'Belum ditentukan',
    lastUpdate:
      row.last_update ?? row.lastUpdate ?? fallback.lastUpdate ?? 'Baru saja',
  };
}

function getNextTongId(bins) {
  const existingIds = new Set(
    bins.map((bin) => String(bin.id).toLowerCase())
  );
  const lastNumber = bins.reduce((largest, bin) => {
    const match = /^tong_(\d+)$/i.exec(String(bin.id));
    return match ? Math.max(largest, Number(match[1])) : largest;
  }, 0);

  let nextNumber = lastNumber + 1;
  let candidate = `tong_${String(nextNumber).padStart(2, '0')}`;
  while (existingIds.has(candidate.toLowerCase())) {
    nextNumber += 1;
    candidate = `tong_${String(nextNumber).padStart(2, '0')}`;
  }
  return candidate;
}

function mapSupabasePetugas(row) {
  const displayValue = (value, fallback) =>
    value === null || value === undefined || String(value).trim() === ''
      ? fallback
      : String(value);

  return {
    id: displayValue(row.id, 'ID tidak tersedia'),
    nama: displayValue(row.nama, 'Nama belum tersedia'),
    email: displayValue(row.email, 'Email belum tersedia'),
    jabatan: displayValue(row.jabatan, 'Jabatan belum diisi'),
    noHp: displayValue(row['no hp'] ?? row.no_hp ?? row.noHp, 'No. HP belum diisi'),
    shift: displayValue(row.shift, 'Shift belum diatur'),
    fotoUrl: row.foto_url ?? row.fotoUrl ?? null,
    onDuty:
      row.on_duty === true
        ? 'Sedang bertugas'
        : row.on_duty === false
          ? 'Tidak bertugas'
          : 'Status belum tersedia',
  };
}

function BinSizePreview({
  binId,
  heightCm,
  percentage,
  location,
  hasData,
  hasBinDepth,
  connectionStatus,
  connectionError,
  onPress,
  cardWidth,
}) {
  const safePercentage = Math.max(0, Math.min(100, Number(percentage) || 0));
  const isFull = safePercentage >= 90;
  const fillHeight = useRef(new Animated.Value(safePercentage)).current;
  const waveProgress = useRef(new Animated.Value(0)).current;
  const isConnected = connectionStatus === 'connected' && hasData;
  const displayedBinId = binId || 'tong_01';
  const statusLabel = {
    connected: hasData ? 'ONLINE' : 'NO DATA',
    connecting: 'SYNC',
    error: 'ERROR',
    demo: 'DEMO',
  }[connectionStatus];
  const statusHint = {
    connected: hasData
      ? !hasBinDepth
        ? 'Ukuran tong belum diatur'
        : 'Ukuran dimasukkan manual'
      : `Data ${displayedBinId} belum tersedia di Supabase`,
    connecting: 'Menghubungkan Supabase...',
    error: `Supabase: ${connectionError || 'koneksi gagal'}`,
    demo: 'Mode demo',
  }[connectionStatus];
  const animatedFillHeight = fillHeight.interpolate({
    inputRange: [0, 100],
    outputRange: [0, 124],
  });
  const fillColor = safePercentage >= 90 ? '#E53935' : '#3B82F6';
  const waveTranslateX = waveProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [-14, 14],
  });

  useEffect(() => {
    Animated.timing(fillHeight, {
      toValue: safePercentage,
      duration: 500,
      useNativeDriver: false,
    }).start();
  }, [fillHeight, safePercentage]);

  useEffect(() => {
    if (!isFull) {
      waveProgress.setValue(0);
      return undefined;
    }

    const waveAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(waveProgress, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(waveProgress, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    waveAnimation.start();
    return () => waveAnimation.stop();
  }, [isFull, waveProgress]);

  return (
    <TouchableOpacity
      style={[styles.sensorCard, cardWidth ? { width: cardWidth } : null]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`Ukuran tong ${displayedBinId}`}
    >
      <View style={styles.sensorCardHeader}>
        <View style={styles.sensorCardTitleGroup}>
          <Text style={styles.sensorCardTitle}>Ukuran Tong</Text>
          <Text style={styles.sensorCardSubtitle}>
            ID tong: {displayedBinId}
          </Text>
        </View>
        <View
          style={[
            styles.sensorStatusBadge,
            isConnected
              ? styles.sensorStatusLive
              : connectionStatus === 'error'
                ? styles.sensorStatusError
                : styles.sensorStatusDemo,
          ]}
        >
          <View
            style={[
              styles.sensorStatusDot,
              connectionStatus === 'error' && styles.sensorStatusDotError,
            ]}
          />
          <Text style={styles.sensorStatusText}>{statusLabel}</Text>
        </View>
      </View>

      <View style={styles.sensorPreviewBody}>
        <View style={styles.sensorVisual}>
          <View style={styles.sensorLid}>
            <View style={styles.sensorLidHandle} />
          </View>
          <View style={styles.sensorCan}>
            <View style={styles.sensorLiquidArea}>
              <Animated.View
                style={[
                  styles.sensorFill,
                  { height: animatedFillHeight, backgroundColor: fillColor },
                ]}
              >
                {isFull ? (
                  <>
                    <Animated.View
                      style={[
                        styles.sensorWave,
                        { transform: [{ translateX: waveTranslateX }] },
                      ]}
                    />
                    <Animated.View
                      style={[
                        styles.sensorWaveSecondary,
                        {
                          transform: [
                            { translateX: Animated.multiply(waveTranslateX, -1) },
                          ],
                        },
                      ]}
                    />
                  </>
                ) : null}
              </Animated.View>
            </View>
            <View style={styles.sensorCanRibLeft} />
            <View style={styles.sensorCanRibRight} />
          </View>
        </View>

        <View style={styles.sensorControls}>
          <Text style={styles.sensorSizeValue}>
            {hasBinDepth ? `${heightCm} cm` : 'Belum diisi'}
          </Text>
          <Text style={styles.sensorLocation} numberOfLines={2}>
            {location || 'Lokasi belum diatur'}
          </Text>
          <Text style={styles.sensorSizeLabel}>
            Tinggi total · terisi {safePercentage}%
          </Text>
          <Text
            style={[
              styles.sensorModeHint,
              hasData && !hasBinDepth && styles.sensorModeHintWarning,
            ]}
            numberOfLines={2}
          >
            {statusHint}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function PetugasProfileCard({
  profile,
  status,
  error,
  realtimeStatus,
  realtimeError,
  onRetry,
  onPress,
}) {
  const canOpenProfile = status === 'connected' && Boolean(profile);
  const statusLabel =
    realtimeStatus === 'error' || status === 'error'
      ? 'ERROR'
      : realtimeStatus === 'connected'
        ? 'LIVE'
        : 'SYNC';
  const statusStyle =
    statusLabel === 'LIVE'
      ? styles.sensorStatusLive
      : statusLabel === 'ERROR'
        ? styles.sensorStatusError
        : styles.sensorStatusDemo;

  return (
    <View style={styles.sensorCard}>
      <View style={styles.sensorCardHeader}>
        <TouchableOpacity
          style={styles.sensorCardTitleGroup}
          onPress={onPress}
          disabled={!canOpenProfile}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Buka detail profil petugas"
        >
          <Text style={styles.sensorCardTitle}>Profil Petugas</Text>
          <Text style={styles.sensorCardSubtitle}>Data dari tabel Supabase petugas</Text>
        </TouchableOpacity>
        <View
          style={[
            styles.sensorStatusBadge,
            statusStyle,
          ]}
        >
          <View
            style={[
              styles.sensorStatusDot,
              statusLabel === 'ERROR'
                ? styles.sensorStatusDotError
                : statusLabel !== 'LIVE' && styles.dashboardMetricDot,
            ]}
          />
          <Text style={styles.sensorStatusText}>{statusLabel}</Text>
        </View>
      </View>

      <View style={[styles.sensorPreviewBody, styles.dashboardMetricBody, styles.petugasProfileBody]}>
        <TouchableOpacity
          style={[styles.dashboardMetricIcon, styles.petugasProfileIcon]}
          onPress={onPress}
          disabled={!canOpenProfile}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Buka detail profil petugas"
        >
          {profile?.fotoUrl ? (
            <Image
              source={{ uri: profile.fotoUrl }}
              style={styles.petugasProfileImage}
            />
          ) : (
            <Ionicons
              name={profile ? 'person' : 'person-outline'}
              size={30}
              color="#FFB300"
            />
          )}
        </TouchableOpacity>
        {status === 'connected' && profile ? (
          <View style={styles.petugasProfileInfo}>
            <TouchableOpacity
              style={styles.petugasProfileOpenButton}
              onPress={onPress}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Buka detail profil ${profile.nama}`}
            >
              <View style={styles.petugasProfileOpenText}>
                <Text style={styles.petugasProfileName} numberOfLines={1}>
                  {profile.nama}
                </Text>
                <Text style={styles.petugasProfileDetail}>ID: {profile.id}</Text>
                <Text style={styles.petugasProfileDetail}>Email: {profile.email}</Text>
                <Text style={styles.petugasProfileDetail}>Jabatan: {profile.jabatan}</Text>
                <Text style={styles.petugasProfileDetail}>No. HP: {profile.noHp}</Text>
                <Text style={styles.petugasProfileDetail}>Shift: {profile.shift}</Text>
              </View>
            </TouchableOpacity>
            {error ? (
              <>
                <Text style={styles.petugasProfileError}>{error}</Text>
                <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
                  <Text style={styles.retryButtonText}>Coba lagi</Text>
                </TouchableOpacity>
              </>
            ) : null}
            {realtimeError ? (
              <>
                <Text style={styles.petugasProfileError}>
                  Realtime terputus: {realtimeError}
                </Text>
                <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
                  <Text style={styles.retryButtonText}>Sambungkan ulang</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        ) : (
          <View style={styles.petugasProfileInfo}>
            {status === 'connecting' ? (
              <ActivityIndicator color="#0A1D6E" />
            ) : null}
            <Text style={styles.petugasProfileMessage}>
              {status === 'connecting'
                ? 'Memuat profil petugas...'
                : status === 'empty'
                  ? 'Belum ada profil di tabel petugas.'
                  : 'Gagal memuat profil petugas.'}
            </Text>
            {status === 'error' ? (
              <Text style={styles.petugasProfileError}>{error}</Text>
            ) : null}
            {realtimeError ? (
              <Text style={styles.petugasProfileError}>
                Realtime: {realtimeError}
              </Text>
            ) : null}
            {status === 'error' || status === 'empty' || realtimeError ? (
              <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
                <Text style={styles.retryButtonText}>
                  {status === 'empty' ? 'Coba lagi' : 'Sambungkan ulang'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
}

function AppScreenHeader({ title, subtitle, onMenuPress, rightAccessory }) {
  return (
    <View style={styles.blueHeader}>
      <View style={styles.headerTopRow}>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={onMenuPress}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Buka menu"
        >
          <Ionicons name="menu" size={26} color="#FFFFFF" />
        </TouchableOpacity>
        {rightAccessory || (
          <View style={styles.headerLogoBadge}>
            <Image
              source={require('./assets/images/smarttrash-logo-transparent.png')}
              resizeMode="contain"
              style={styles.headerLogo}
            />
          </View>
        )}
      </View>
      <Text style={styles.headerTitle}>{title}</Text>
      <Text style={styles.headerSubtitle}>{subtitle}</Text>
    </View>
  );
}

function BottomNavigation({ activeScreen, onNavigate }) {
  const items = [
    { screen: 'Profile', label: 'Detail', icon: 'person-outline' },
    { screen: 'Dashboard', label: 'Dashboard', icon: 'home-outline' },
    { screen: 'Reminder', label: 'Reminder', icon: 'alert-circle-outline' },
  ];
  const { width: screenWidth } = useWindowDimensions();
  const dockWidth = Math.min(screenWidth * 0.84, 350);
  const itemWidth = (dockWidth - 14) / items.length;
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.screen === activeScreen)
  );
  const indicatorX =
    7 + (itemWidth - 38) / 2 + activeIndex * itemWidth;
  const activeIndicatorX = useRef(new Animated.Value(indicatorX)).current;

  useEffect(() => {
    const animation = Animated.spring(activeIndicatorX, {
      toValue: indicatorX,
      damping: 22,
      stiffness: 170,
      mass: 0.9,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [activeIndicatorX, indicatorX]);

  return (
    <View style={styles.bottomNavigation} accessibilityRole="tablist">
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bottomNavigationIndicator,
          {
            transform: [
              { translateX: activeIndicatorX },
              { translateY: -19 },
            ],
          },
        ]}
      />
      {items.map((item) => {
        const isActive = activeScreen === item.screen;
        return (
          <TouchableOpacity
            key={item.screen}
            style={styles.bottomNavigationItem}
            onPress={() => onNavigate(item.screen)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={item.label}
          >
            <View
              style={[
                styles.bottomNavigationIconWrap,
                item.screen === 'Dashboard' &&
                  styles.bottomNavigationCenterIconWrap,
              ]}
            >
              <Ionicons
                name={
                  isActive && item.screen === 'Dashboard' ? 'home' : item.icon
                }
                size={item.screen === 'Dashboard' ? 22 : 20}
                color={isActive ? '#FFFFFF' : '#AAB7D0'}
              />
            </View>
            <Text
              style={[
                styles.bottomNavigationLabel,
                isActive && styles.bottomNavigationLabelActive,
              ]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PetugasProfileScreen({ profile, onMenuPress, onSave }) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [editName, setEditName] = useState(profile.nama);
  const [editPhone, setEditPhone] = useState(profile.noHp);
  const [editShift, setEditShift] = useState(profile.shift);
  const [editPhotoUri, setEditPhotoUri] = useState(profile.fotoUrl);
  const [selectedPhotoAsset, setSelectedPhotoAsset] = useState(null);
  const details = [
    ['ID Petugas', profile.id],
    ['Email', profile.email],
    ['Jabatan', profile.jabatan],
    ['Nomor HP', profile.noHp],
    ['Shift', profile.shift],
    ['Status Tugas', profile.onDuty],
  ];

  const openEditProfile = () => {
    setEditName(profile.nama);
    setEditPhone(
      profile.noHp === '-' || profile.noHp === 'No. HP belum diisi'
        ? ''
        : profile.noHp
    );
    setEditShift(
      PETUGAS_SHIFT_OPTIONS.includes(profile.shift)
        ? profile.shift
        : DEFAULT_PETUGAS_SHIFT
    );
    setEditPhotoUri(profile.fotoUrl);
    setSelectedPhotoAsset(null);
    setSaveError('');
    setIsEditing(true);
  };

  const chooseProfilePhoto = async () => {
    setIsPickingPhoto(true);
    setSaveError('');
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Izinkan akses foto untuk memilih foto profil.');
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset?.uri) {
        throw new Error('Foto yang dipilih tidak dapat dibaca.');
      }
      if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
        throw new Error('Ukuran foto maksimal 5 MB.');
      }
      const mimeType = (asset.mimeType || 'image/jpeg').toLowerCase();
      if (
        ![
          'image/jpeg',
          'image/png',
          'image/webp',
          'image/heic',
          'image/heif',
        ].includes(mimeType)
      ) {
        throw new Error('Pilih foto berformat JPEG, PNG, WebP, atau HEIC.');
      }

      setSelectedPhotoAsset({ ...asset, mimeType });
      setEditPhotoUri(asset.uri);
    } catch (error) {
      setSaveError(formatError(error));
    } finally {
      setIsPickingPhoto(false);
    }
  };

  const saveProfile = async () => {
    if (!editName.trim()) {
      setSaveError('Nama lengkap wajib diisi.');
      return;
    }
    if (!editPhone.trim()) {
      setSaveError('Nomor HP wajib diisi.');
      return;
    }
    if (!PETUGAS_SHIFT_OPTIONS.includes(editShift)) {
      setSaveError('Pilih jadwal shift yang tersedia.');
      return;
    }

    setIsSaving(true);
    setSaveError('');
    try {
      await onSave({
        nama: editName.trim(),
        noHp: editPhone.trim(),
        shift: editShift,
        photoAsset: selectedPhotoAsset,
      });
      setIsEditing(false);
    } catch (error) {
      setSaveError(formatError(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A1D6E" />
      <AppScreenHeader
        title="Detail Profil Petugas"
        subtitle="Informasi akun petugas"
        onMenuPress={onMenuPress}
      />

      <ScrollView contentContainerStyle={styles.profilePageContent}>
        <View style={styles.profilePageCard}>
          <TouchableOpacity
            style={styles.profilePageEditButton}
            onPress={openEditProfile}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Edit profil petugas"
          >
            <Ionicons name="create-outline" size={17} color="#FFFFFF" />
            <Text style={styles.profilePageEditButtonText}>Edit Profil</Text>
          </TouchableOpacity>

          <View style={styles.profilePageHero}>
            <View style={styles.profilePageAvatar}>
              {profile.fotoUrl ? (
                <Image
                  source={{ uri: profile.fotoUrl }}
                  style={styles.profilePageAvatarImage}
                />
              ) : (
                <Ionicons name="person" size={38} color="#FFB300" />
              )}
            </View>
            <View style={styles.profilePageIdentity}>
              <Text style={styles.profilePageName}>{profile.nama}</Text>
              <Text style={styles.profilePageRole}>{profile.jabatan}</Text>
            </View>
          </View>

          <View style={styles.profilePageDetails}>
            {details.map(([label, value]) => (
              <View key={label} style={styles.profilePageDetailRow}>
                <Text style={styles.profilePageDetailLabel}>{label}</Text>
                <Text style={styles.profilePageDetailValue}>{value}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      <Modal
        visible={isEditing}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSaving && !isPickingPhoto) setIsEditing(false);
        }}
      >
        <View style={styles.profileEditOverlay}>
          <TouchableOpacity
            style={styles.profileEditBackdrop}
            activeOpacity={1}
            disabled={isSaving || isPickingPhoto}
            onPress={() => setIsEditing(false)}
            accessibilityRole="button"
            accessibilityLabel="Tutup edit profil"
          />
          <View style={styles.profileEditCard}>
            <ScrollView
              contentContainerStyle={styles.profileEditContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.profileEditTitle}>Edit Profil Petugas</Text>

              <View style={styles.profileEditPhotoRow}>
                <View style={styles.profileEditAvatar}>
                  {editPhotoUri ? (
                    <Image
                      source={{ uri: editPhotoUri }}
                      style={styles.profileEditAvatarImage}
                    />
                  ) : (
                    <Ionicons name="person" size={30} color="#FFB300" />
                  )}
                </View>
                <View style={styles.profileEditPhotoActions}>
                  <Text style={styles.profileEditPhotoLabel}>Foto Profil</Text>
                  <TouchableOpacity
                    style={styles.profileEditPhotoButton}
                    onPress={chooseProfilePhoto}
                    disabled={isSaving || isPickingPhoto}
                    activeOpacity={0.75}
                  >
                    {isPickingPhoto ? (
                      <ActivityIndicator size="small" color="#0A1D6E" />
                    ) : (
                      <Text style={styles.profileEditPhotoButtonText}>
                        {editPhotoUri ? 'Ubah Foto' : 'Pilih Foto'}
                      </Text>
                    )}
                  </TouchableOpacity>
                  <Text style={styles.profileEditPhotoHint}>
                    JPEG, PNG, WebP, atau HEIC · maks. 5 MB
                  </Text>
                </View>
              </View>

              <Text style={styles.authLabel}>Nama Lengkap</Text>
              <TextInput
                style={styles.authInput}
                value={editName}
                onChangeText={setEditName}
                autoCapitalize="words"
                editable={!isSaving}
              />

              <Text style={styles.authLabel}>No. HP</Text>
              <TextInput
                style={styles.authInput}
                value={editPhone}
                onChangeText={setEditPhone}
                placeholder="08xxxxxxxxxx"
                placeholderTextColor="#8A94A6"
                keyboardType="phone-pad"
                editable={!isSaving}
              />

              <Text style={styles.authLabel}>Shift</Text>
              {PETUGAS_SHIFT_OPTIONS.map((option) => (
                <TouchableOpacity
                  key={option}
                  style={[
                    styles.profileEditShiftOption,
                    option === editShift && styles.profileEditShiftSelected,
                  ]}
                  onPress={() => setEditShift(option)}
                  disabled={isSaving}
                  activeOpacity={0.75}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: option === editShift }}
                >
                  <Text style={styles.profileEditShiftText}>{option}</Text>
                  {option === editShift ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color="#0A1D6E"
                    />
                  ) : null}
                </TouchableOpacity>
              ))}

              {saveError ? (
                <Text style={styles.authError}>{saveError}</Text>
              ) : null}

              <View style={styles.profileEditActions}>
                <TouchableOpacity
                  style={styles.profileEditCancelButton}
                  onPress={() => setIsEditing(false)}
                  disabled={isSaving || isPickingPhoto}
                  activeOpacity={0.75}
                >
                  <Text style={styles.profileEditCancelText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.authButton,
                    styles.profileEditSaveButton,
                    (isSaving || isPickingPhoto) && styles.authButtonDisabled,
                  ]}
                  onPress={saveProfile}
                  disabled={isSaving || isPickingPhoto}
                  activeOpacity={0.85}
                >
                  {isSaving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.authButtonText}>Simpan</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function SupabaseLoginScreen({
  mode,
  onModeChange,
  fullName,
  onFullNameChange,
  phone,
  onPhoneChange,
  shift,
  onShiftChange,
  isShiftPickerOpen,
  onShiftPickerToggle,
  onShiftPickerClose,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  termsAccepted,
  onTermsToggle,
  error,
  notice,
  isLoading,
  onSubmit,
}) {
  const isRegistering = mode === 'signup';
  const [shouldRenderShiftOptions, setShouldRenderShiftOptions] = useState(false);
  const shiftDropdownProgress = useRef(new Animated.Value(0)).current;
  const authEntryProgress = useRef(new Animated.Value(0)).current;
  const authCardProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isShiftPickerOpen) setShouldRenderShiftOptions(true);

    Animated.timing(shiftDropdownProgress, {
      toValue: isShiftPickerOpen ? 1 : 0,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !isShiftPickerOpen) {
        setShouldRenderShiftOptions(false);
      }
    });
  }, [isShiftPickerOpen, shiftDropdownProgress]);

  useEffect(() => {
    const colorTransition = Animated.timing(authEntryProgress, {
      toValue: 1,
      duration: 620,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    const cardEntrance = Animated.sequence([
      Animated.delay(120),
      Animated.timing(authCardProgress, {
        toValue: 1,
        duration: 680,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    colorTransition.start();
    cardEntrance.start();
    return () => {
      colorTransition.stop();
      cardEntrance.stop();
    };
  }, [authCardProgress, authEntryProgress]);

  const authBackgroundColor = authEntryProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['#0B1932', '#F4F7FC'],
  });
  const authHeroBackgroundColor = authEntryProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['#0B1932', '#0A1D6E'],
  });
  const authHeroTranslateY = authEntryProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [-18, 0],
  });
  const authCardTranslateY = authCardProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [110, 0],
  });

  return (
    <KeyboardAvoidingView
      style={[styles.authRoot, { backgroundColor: 'transparent' }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          { backgroundColor: authBackgroundColor },
        ]}
      />
      <SafeAreaView style={styles.authSafeArea}>
        <ScrollView
          contentContainerStyle={styles.authScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View
            style={[
              styles.authSignupHero,
              !isRegistering && styles.authLoginHero,
              {
                backgroundColor: authHeroBackgroundColor,
                opacity: authEntryProgress,
                transform: [{ translateY: authHeroTranslateY }],
              },
            ]}
          >
            <Image
              source={require('./assets/images/smarttrash-logo-transparent.png')}
              resizeMode="contain"
              style={
                isRegistering ? styles.authSignupLogo : styles.authLoginLogo
              }
            />
            <Text style={styles.authSignupTitle}>
              {isRegistering ? 'Daftar Akun Petugas' : 'Masuk ke SmartTrashApp'}
            </Text>
            <Text style={styles.authSignupSubtitle}>
              {isRegistering
                ? 'Buat akun SmartTrashApp dengan Gmail Anda.'
                : 'Masuk menggunakan akun Gmail Anda.'}
            </Text>
          </Animated.View>

          <Animated.View
            style={[
              styles.authCard,
              isRegistering && styles.authSignupCard,
              !isRegistering && styles.authLoginCard,
              {
                opacity: authCardProgress,
                transform: [{ translateY: authCardTranslateY }],
              },
            ]}
          >
            {isRegistering ? (
              <Text style={styles.authSignupFormTitle}>Informasi Akun</Text>
            ) : (
              <Text style={styles.authSignupFormTitle}>Masuk ke akun Anda</Text>
            )}

            {isRegistering ? (
              <>
                <Text style={styles.authLabel}>Nama Lengkap</Text>
                <TextInput
                  style={styles.authInput}
                  value={fullName}
                  onChangeText={onFullNameChange}
                  placeholder="Nama lengkap"
                  placeholderTextColor="#8A94A6"
                  autoCapitalize="words"
                  autoComplete="name"
                  textContentType="name"
                  editable={!isLoading}
                  returnKeyType="next"
                />
              </>
            ) : null}

            <Text style={styles.authLabel}>Email</Text>
            <TextInput
              style={styles.authInput}
              value={email}
              onChangeText={onEmailChange}
              placeholder="nama@gmail.com"
              placeholderTextColor="#8A94A6"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              editable={!isLoading}
              returnKeyType="next"
            />

            {isRegistering ? (
              <>
                <Text style={styles.authLabel}>No. HP</Text>
                <TextInput
                  style={styles.authInput}
                  value={phone}
                  onChangeText={onPhoneChange}
                  placeholder="08xxxxxxxxxx"
                  placeholderTextColor="#8A94A6"
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  editable={!isLoading}
                  returnKeyType="next"
                />

                <Text style={styles.authLabel}>Shift</Text>
                <View
                  style={[
                    styles.authShiftPicker,
                    isShiftPickerOpen && styles.authShiftPickerOpen,
                  ]}
                >
                  <TouchableOpacity
                    style={[
                      styles.authInput,
                      styles.authShiftSelector,
                      isShiftPickerOpen && styles.authShiftSelectorOpen,
                    ]}
                    onPress={onShiftPickerToggle}
                    disabled={isLoading}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Pilih shift, saat ini ${shift}`}
                    accessibilityState={{ expanded: isShiftPickerOpen }}
                  >
                    <Text style={styles.authShiftValue}>{shift}</Text>
                    <Ionicons
                      name={isShiftPickerOpen ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color="#6E7A94"
                    />
                  </TouchableOpacity>
                  {shouldRenderShiftOptions ? (
                    <Animated.View
                      style={[
                        styles.authShiftOptions,
                        {
                          opacity: shiftDropdownProgress,
                          transform: [
                            {
                              translateY: shiftDropdownProgress.interpolate({
                                inputRange: [0, 1],
                                outputRange: [-8, 0],
                              }),
                            },
                          ],
                        },
                      ]}
                      pointerEvents={isShiftPickerOpen ? 'auto' : 'none'}
                    >
                      {PETUGAS_SHIFT_OPTIONS.map((option) => (
                        <TouchableOpacity
                          key={option}
                          style={[
                            styles.authShiftOption,
                            option === shift && styles.authShiftOptionSelected,
                          ]}
                          onPress={() => {
                            onShiftChange(option);
                            onShiftPickerClose();
                          }}
                          activeOpacity={0.75}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: option === shift }}
                        >
                          <Text style={styles.authShiftOptionText}>{option}</Text>
                          {option === shift ? (
                            <Ionicons
                              name="checkmark-circle"
                              size={20}
                              color="#0A1D6E"
                            />
                          ) : null}
                        </TouchableOpacity>
                      ))}
                    </Animated.View>
                  ) : null}
                </View>
              </>
            ) : null}

            <Text style={styles.authLabel}>Kata sandi</Text>
            <TextInput
              style={styles.authInput}
              value={password}
              onChangeText={onPasswordChange}
              placeholder="Masukkan kata sandi"
              placeholderTextColor="#8A94A6"
              secureTextEntry
              autoCapitalize="none"
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              textContentType={isRegistering ? 'newPassword' : 'password'}
              editable={!isLoading}
              returnKeyType={isRegistering ? 'next' : 'done'}
              onSubmitEditing={isRegistering ? undefined : onSubmit}
            />

            {isRegistering ? (
              <>
                <Text style={styles.authLabel}>Ulangi kata sandi</Text>
                <TextInput
                  style={styles.authInput}
                  value={confirmPassword}
                  onChangeText={onConfirmPasswordChange}
                  placeholder="Ulangi kata sandi"
                  placeholderTextColor="#8A94A6"
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  editable={!isLoading}
                  returnKeyType="done"
                  onSubmitEditing={onSubmit}
                />
              </>
            ) : null}

            {isRegistering ? (
              <TouchableOpacity
                style={styles.authTerms}
                onPress={onTermsToggle}
                disabled={isLoading}
                activeOpacity={0.75}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: termsAccepted }}
              >
                <View
                  style={[
                    styles.authCheckbox,
                    termsAccepted && styles.authCheckboxSelected,
                  ]}
                >
                  {termsAccepted ? (
                    <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                  ) : null}
                </View>
                <Text style={styles.authTermsText}>
                  Saya menyetujui syarat dan ketentuan penggunaan.
                </Text>
              </TouchableOpacity>
            ) : null}

            {error ? <Text style={styles.authError}>{error}</Text> : null}
            {notice ? <Text style={styles.authNotice}>{notice}</Text> : null}

            <TouchableOpacity
              style={[
                styles.authButton,
                isLoading && styles.authButtonDisabled,
              ]}
              onPress={onSubmit}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.authButtonText}>
                  {isRegistering ? 'Buat akun' : 'Masuk'}
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.authModeButton}
              onPress={() => onModeChange(isRegistering ? 'login' : 'signup')}
              disabled={isLoading}
            >
              <Text style={styles.authModeText}>
                {isRegistering
                  ? 'Sudah punya akun? Masuk'
                  : 'Belum punya akun? Daftar Gmail'}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

export default function App() {
  const { width: screenWidth } = useWindowDimensions();
  const [bins, setBins] = useState([]);
  const [hasLoadedBins, setHasLoadedBins] = useState(false);
  const [activeSensorIndex, setActiveSensorIndex] = useState(0);
  const activeSensorIndexRef = useRef(0);
  const sensorCarouselRef = useRef(null);
  const [petugasProfile, setPetugasProfile] = useState(null);
  const [petugasStatus, setPetugasStatus] = useState('connecting');
  const [petugasError, setPetugasError] = useState('');
  const [petugasRealtimeStatus, setPetugasRealtimeStatus] = useState('connecting');
  const [petugasRealtimeError, setPetugasRealtimeError] = useState('');
  const [petugasRefreshKey, setPetugasRefreshKey] = useState(0);
  const [authSession, setAuthSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [authMode, setAuthMode] = useState('login');
  const [authFullName, setAuthFullName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authShift, setAuthShift] = useState(DEFAULT_PETUGAS_SHIFT);
  const [isShiftPickerOpen, setIsShiftPickerOpen] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authTermsAccepted, setAuthTermsAccepted] = useState(false);
  const [authError, setAuthError] = useState(
    supabase ? '' : 'Konfigurasi Supabase belum tersedia.'
  );
  const [authNotice, setAuthNotice] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [connectionStatus, setConnectionStatus] = useState(
    supabase ? 'connecting' : 'demo'
  );
  const [connectionError, setConnectionError] = useState('');
  const [binsRefreshKey, setBinsRefreshKey] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [currentScreen, setCurrentScreen] = useState('Dashboard');
  const [isSubScreenClosing, setIsSubScreenClosing] = useState(false);
  const [showStartupAnimation, setShowStartupAnimation] = useState(true);
  const [hasMinimumStartupDurationElapsed, setHasMinimumStartupDurationElapsed] =
    useState(false);
  const [pendingEmptyBin, setPendingEmptyBin] = useState(null);
  const [isEmptyingBin, setIsEmptyingBin] = useState(false);
  const [emptyBinError, setEmptyBinError] = useState('');
  const [isAddBinModalOpen, setIsAddBinModalOpen] = useState(false);
  const [newBinLocation, setNewBinLocation] = useState('');
  const [newBinDepth, setNewBinDepth] = useState('');
  const [editingBinSize, setEditingBinSize] = useState(null);
  const [isAddingBin, setIsAddingBin] = useState(false);
  const [addBinError, setAddBinError] = useState('');
  const [pendingDeleteBin, setPendingDeleteBin] = useState(null);
  const [isDeletingBin, setIsDeletingBin] = useState(false);
  const [deleteBinError, setDeleteBinError] = useState('');
  const [reminderBinId, setReminderBinId] = useState(null);
  const [isWifiSetupOpen, setIsWifiSetupOpen] = useState(false);
  const [wifiScreenMode, setWifiScreenMode] = useState('devices');
  const [selectedWifiDeviceId, setSelectedWifiDeviceId] = useState('');
  const [wifiDeviceAddresses, setWifiDeviceAddresses] = useState({});
  const [wifiAddressInput, setWifiAddressInput] = useState('');
  const [wifiBaseUrl, setWifiBaseUrl] = useState(WIFI_DEVICE_URL);
  const [wifiDeviceInfo, setWifiDeviceInfo] = useState(null);
  const [wifiStatus, setWifiStatus] = useState(null);
  const [wifiNetworks, setWifiNetworks] = useState([]);
  const [wifiSelectedSsid, setWifiSelectedSsid] = useState('');
  const [wifiManualSsid, setWifiManualSsid] = useState('');
  const [wifiRouterPassword, setWifiRouterPassword] = useState('');
  const [wifiAdminPassword, setWifiAdminPassword] = useState(WIFI_ADMIN_PASSWORD);
  const [wifiShowPassword, setWifiShowPassword] = useState(false);
  const [wifiLoading, setWifiLoading] = useState('');
  const [wifiError, setWifiError] = useState('');
  const [wifiConnectionStatus, setWifiConnectionStatus] = useState('idle');
  const [monitoringStatus, setMonitoringStatus] = useState('waiting');
  const sidebarWidth = Math.min(screenWidth * 0.9, 380);
  const notifiedBinsRef = useRef({}); // Mencegah spam notifikasi berulang untuk tong yang sama
  const newBinDepthInputRef = useRef(null);
  const splashOpacity = useRef(new Animated.Value(1)).current;
  const splashLoadingProgress = useRef(new Animated.Value(0)).current;
  const subScreenOpacity = useRef(new Animated.Value(0)).current;
  const sidebarTranslateX = useRef(new Animated.Value(-sidebarWidth)).current;
  const sidebarBackdropOpacity = useRef(new Animated.Value(0)).current;
  const dashboardScale = useRef(new Animated.Value(1)).current;
  const dashboardScrimOpacity = useRef(new Animated.Value(0)).current;
  const selectedPetugasIdRef = useRef(null);
  const wifiPollControllerRef = useRef(null);
  const wifiConnectionInProgressRef = useRef(false);
  const wifiConnectionAttemptRef = useRef(0);
  const selectedWifiDeviceIdRef = useRef('');
  const isSidebarClosingRef = useRef(false);
  const isClosingSubScreenRef = useRef(false);
  const isAuthenticated = Boolean(authSession);
  const isSubScreenVisible =
    currentScreen === 'Reminder' ||
    currentScreen === 'Profile' ||
    isSubScreenClosing;
  const selectedWifiDevice = bins.find((bin) => bin.id === selectedWifiDeviceId);
  const wifiDeviceBin = selectedWifiDevice;
  const wifiDeviceLastUpdate = wifiDeviceBin?.lastUpdate ?? null;

  const openWifiSetup = () => {
    wifiConnectionAttemptRef.current += 1;
    selectedWifiDeviceIdRef.current = '';
    setSelectedWifiDeviceId('');
    setWifiScreenMode('devices');
    setWifiError('');
    setWifiLoading('');
    setWifiStatus(null);
    setIsWifiSetupOpen(true);
  };

  const stopWifiStatusPolling = () => {
    wifiPollControllerRef.current?.abort();
    wifiPollControllerRef.current = null;
  };

  const closeWifiSetup = () => {
    wifiConnectionAttemptRef.current += 1;
    stopWifiStatusPolling();
    wifiConnectionInProgressRef.current = false;
    setWifiLoading('');
    setIsWifiSetupOpen(false);
  };

  const resetWifiStatusTracking = () => {
    stopWifiStatusPolling();
    setWifiConnectionStatus('idle');
  };

  const requestWifiApi = async (baseUrl, path, options = {}) => {
    if (!wifiAdminPassword.trim()) {
      throw new Error('Masukkan password autentikasi admin firmware.');
    }
    const { timeoutMs = 8000, signal: externalSignal, ...fetchOptions } = options;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const abortRequest = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', abortRequest, { once: true });
    }
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...fetchOptions,
        headers: {
          Authorization: `Basic ${encodeBasicAuth('admin', wifiAdminPassword)}`,
          'Content-Type': 'application/json',
          'X-Setup-Request': '1',
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      const text = await response.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = { message: text };
        }
      }
      if (!response.ok) {
        throw new Error(data?.error || data?.message || `HTTP ${response.status}`);
      }
      return data || {};
    } finally {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', abortRequest);
    }
  };

  const loadWifiDeviceInfo = async (
    baseUrl = wifiBaseUrl,
    deviceId = selectedWifiDeviceId
  ) => {
    setWifiLoading('info');
    setWifiError('');
    let lastError = null;
    const candidates = [
      baseUrl,
      ...(deviceId === 'tong_01' ? [`http://${WIFI_LAST_IP}`] : []),
    ].filter((url, index, urls) => urls.indexOf(url) === index);
    for (const candidate of candidates) {
      try {
        const [info, status] = await Promise.all([
          requestWifiApi(candidate, '/api/device/info'),
          requestWifiApi(candidate, '/api/wifi/status'),
        ]);
        if (String(info.device_id || '') !== deviceId) {
          throw new Error(
            `Alamat ini merespons sebagai ${info.device_id || 'perangkat tidak dikenal'}, bukan ${deviceId}.`
          );
        }
        if (selectedWifiDeviceIdRef.current !== deviceId) return;
        setWifiBaseUrl(candidate);
        setWifiDeviceInfo(info);
        setWifiStatus(status);
        setWifiConnectionStatus(
          status.connected === true && status.connection_status === 'connected'
            ? 'connected'
            : 'idle'
        );
        setWifiLoading('');
        return;
      } catch (error) {
        lastError = error;
      }
    }
    if (selectedWifiDeviceIdRef.current !== deviceId) return;
    setWifiLoading('');
    setWifiError(
      lastError
        ? `Perangkat ${deviceId} tidak dapat diverifikasi: ${formatError(lastError)}`
        : 'Alamat perangkat belum tersedia.'
    );
  };

  const selectWifiDevice = async (bin) => {
    wifiConnectionAttemptRef.current += 1;
    const deviceId = String(bin.id);
    selectedWifiDeviceIdRef.current = deviceId;
    setSelectedWifiDeviceId(deviceId);
    setWifiScreenMode('menu');
    setWifiError('');
    setWifiStatus(null);
    setWifiDeviceInfo(null);
    setWifiNetworks([]);
    setWifiRouterPassword('');
    setWifiSelectedSsid('');
    setWifiManualSsid('');
    stopWifiStatusPolling();
    wifiConnectionInProgressRef.current = false;
    setWifiConnectionStatus('idle');
    try {
      const storedAddresses = await AsyncStorage.getItem(WIFI_DEVICE_ADDRESSES_KEY);
      const parsedAddresses = storedAddresses ? JSON.parse(storedAddresses) : {};
      const rowAddress =
        bin.device_url || bin.wifi_url || bin.ip_address || bin.ip_address_local;
      const address =
        parsedAddresses[deviceId] ||
        (rowAddress
          ? String(rowAddress).startsWith('http')
            ? String(rowAddress)
            : `http://${rowAddress}`
          : WIFI_DEVICE_URL);
      setWifiDeviceAddresses(parsedAddresses);
      setWifiAddressInput(address);
      setWifiBaseUrl(address);
      await loadWifiDeviceInfo(address, deviceId);
    } catch (error) {
      setWifiError(`Gagal membaca alamat perangkat: ${formatError(error)}`);
    }
  };

  const saveWifiDeviceAddress = async () => {
    const address = wifiAddressInput.trim().replace(/\/+$/, '');
    let parsedUrl;
    try {
      parsedUrl = new URL(address);
    } catch {
      setWifiError('Masukkan alamat perangkat yang valid, misalnya http://192.168.1.50.');
      return;
    }
    if (parsedUrl.protocol !== 'http:' || parsedUrl.pathname !== '/') {
      setWifiError('Alamat perangkat harus berupa alamat HTTP lokal tanpa path.');
      return;
    }
    const nextAddresses = { ...wifiDeviceAddresses, [selectedWifiDeviceId]: address };
    try {
      await AsyncStorage.setItem(WIFI_DEVICE_ADDRESSES_KEY, JSON.stringify(nextAddresses));
      setWifiDeviceAddresses(nextAddresses);
      setWifiBaseUrl(address);
      await loadWifiDeviceInfo(address, selectedWifiDeviceId);
    } catch (error) {
      setWifiError(`Alamat perangkat tidak dapat disimpan: ${formatError(error)}`);
    }
  };

  const beginWifiHotspotSetup = async () => {
    resetWifiStatusTracking();
    setWifiError('');
    setWifiLoading('setup');
    try {
      const info = await requestWifiApi(wifiBaseUrl, '/api/device/info');
      if (String(info.device_id || '') !== selectedWifiDeviceId) {
        throw new Error(`Perangkat yang ditemukan bukan ${selectedWifiDeviceId}.`);
      }
      await requestWifiApi(wifiBaseUrl, '/api/wifi/setup', { method: 'POST', body: '{}' });
      setWifiBaseUrl(WIFI_PORTAL_URL);
      setWifiScreenMode('configure');
      setWifiLoading('');
      await scanWifiNetworks(WIFI_PORTAL_URL);
    } catch (error) {
      setWifiLoading('');
      setWifiError(`Gagal mengaktifkan hotspot: ${formatError(error)}`);
    }
  };

  const scanWifiNetworks = async (baseUrl = wifiBaseUrl) => {
    setWifiLoading('scan');
    setWifiError('');
    try {
      const info = await requestWifiApi(baseUrl, '/api/device/info');
      if (String(info.device_id || '') !== selectedWifiDeviceId) {
        throw new Error(`Hotspot yang ditemukan bukan ${selectedWifiDeviceId}.`);
      }
      const data = await requestWifiApi(baseUrl, '/api/wifi/scan');
      if (data.device_id && String(data.device_id) !== selectedWifiDeviceId) {
        throw new Error(`Hasil scan berasal dari perangkat ${data.device_id}.`);
      }
      setWifiNetworks(Array.isArray(data.networks) ? data.networks : []);
      setWifiStatus(data);
      setWifiLoading('');
    } catch (error) {
      setWifiLoading('');
      setWifiError(`Pemindaian jaringan gagal: ${formatError(error)}. Sambungkan HP ke SmartTrashBin-Setup lalu coba lagi.`);
    }
  };

  const verifyWifiConnection = async (ssid, operationId, controller) => {
    const deadline = Date.now() + WIFI_STATUS_POLL_TIMEOUT_MS;
    const { signal } = controller;
    while (!signal.aborted && Date.now() < deadline) {
      const requestStartedAt = Date.now();
      try {
        const status = await requestWifiApi(
          WIFI_PORTAL_URL,
          '/api/wifi/status',
          {
            timeoutMs: Math.max(1, Math.min(2500, deadline - Date.now())),
            signal,
          }
        );
        if (signal.aborted) return;
        if (Date.now() >= deadline) break;
        if (
          status.connection_status === 'failed' &&
          status.operation_id === operationId
        ) {
          setWifiStatus(status);
          setWifiConnectionStatus('failed');
          setWifiError(
            'Perangkat gagal terhubung ke jaringan. Periksa password dan coba lagi.'
          );
          return;
        }
        if (
          status.connected === true &&
          status.connection_status === 'connected' &&
          status.ssid === ssid &&
          status.operation_id === operationId
        ) {
          setWifiStatus(status);
          setWifiConnectionStatus('connected');
          setWifiError('');
          Alert.alert(
            'Wi-Fi Berhasil Terhubung',
            `Perangkat terhubung ke ${ssid}.`
          );
          return;
        }
      } catch {
        if (signal.aborted) return;
      }

      const waitMs = Math.max(
        0,
        WIFI_STATUS_POLL_INTERVAL_MS - (Date.now() - requestStartedAt)
      );
      if (waitMs > 0) {
        await new Promise((resolve) => {
          const finishWait = () => {
            clearTimeout(timeoutId);
            signal.removeEventListener('abort', finishWait);
            resolve();
          };
          const timeoutId = setTimeout(finishWait, waitMs);
          signal.addEventListener('abort', finishWait, { once: true });
        });
      }
    }

    if (!signal.aborted) {
      setWifiConnectionStatus('timeout');
      setWifiError(
        'Status koneksi belum terverifikasi setelah 60 detik. Ini belum tentu berarti password salah; periksa jaringan HP dan status perangkat, lalu coba lagi.'
      );
    }
  };

  const connectWifiNetwork = async () => {
    if (wifiConnectionInProgressRef.current) return;
    const ssid = (wifiSelectedSsid || wifiManualSsid).trim();
    if (!ssid) {
      setWifiError('Pilih SSID atau masukkan nama jaringan secara manual.');
      return;
    }
    if (!wifiRouterPassword) {
      setWifiError('Masukkan password jaringan Wi-Fi router.');
      return;
    }
    const attemptId = ++wifiConnectionAttemptRef.current;
    wifiConnectionInProgressRef.current = true;
    setWifiLoading('connect');
    setWifiError('');
    setWifiConnectionStatus('connecting');
    try {
      const info = await requestWifiApi(WIFI_PORTAL_URL, '/api/device/info');
      if (wifiConnectionAttemptRef.current !== attemptId) return;
      if (String(info.device_id || '') !== selectedWifiDeviceId) {
        throw new Error(
          `Hotspot yang terhubung bukan perangkat ${selectedWifiDeviceId}.`
        );
      }
      const response = await requestWifiApi(WIFI_PORTAL_URL, '/api/wifi/connect', {
        method: 'POST',
        body: JSON.stringify({ ssid, password: wifiRouterPassword }),
      });
      if (wifiConnectionAttemptRef.current !== attemptId) return;
      setWifiRouterPassword('');
      const operationId = response.operation_id;
      if (response.success !== true || operationId === undefined || operationId === null) {
        throw new Error('Respons perangkat tidak menyertakan operation_id yang valid.');
      }
      const controller = new AbortController();
      wifiPollControllerRef.current = controller;
      await verifyWifiConnection(ssid, operationId, controller);
    } catch (error) {
      if (wifiConnectionAttemptRef.current !== attemptId) return;
      if (wifiPollControllerRef.current?.signal.aborted) return;
      setWifiConnectionStatus('failed');
      setWifiError(`Permintaan koneksi gagal: ${formatError(error)}`);
    } finally {
      if (wifiConnectionAttemptRef.current === attemptId) {
        wifiConnectionInProgressRef.current = false;
        if (!wifiPollControllerRef.current?.signal.aborted) {
          wifiPollControllerRef.current = null;
        }
        setWifiLoading('');
      }
    }
  };

  useEffect(
    () => () => {
      wifiConnectionAttemptRef.current += 1;
      wifiConnectionInProgressRef.current = false;
      stopWifiStatusPolling();
    },
    []
  );

  const openWifiSettings = async () => {
    try {
      await Linking.openSettings();
    } catch (error) {
      setWifiError(
        `Pengaturan Wi-Fi HP tidak dapat dibuka: ${formatError(error)}`
      );
    }
  };

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return undefined;
    }

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setAuthSession(session);
      setAuthLoading(false);
      if (session) setAuthError('');
    });

    const restoreSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!active) return;
        if (error) throw error;
        setAuthSession(data.session);
        setAuthError('');
      } catch (error) {
        if (!active) return;
        setAuthError(error instanceof Error ? error.message : String(error));
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    void restoreSession();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;

    const updateAutoRefresh = (state) => {
      if (state === 'active') {
        supabase.auth.startAutoRefresh();
      } else {
        supabase.auth.stopAutoRefresh();
      }
    };

    updateAutoRefresh(AppState.currentState);
    const subscription = AppState.addEventListener('change', updateAutoRefresh);
    return () => {
      subscription.remove();
      supabase.auth.stopAutoRefresh();
    };
  }, []);

  const handleSignIn = async () => {
    if (!supabase) {
      setAuthError('Konfigurasi Supabase belum tersedia.');
      return;
    }
    const email = authEmail.trim().toLowerCase();
    if (!email.endsWith('@gmail.com')) {
      setAuthError('Gunakan alamat Gmail yang valid.');
      return;
    }
    if (!authPassword) {
      setAuthError('Kata sandi wajib diisi.');
      return;
    }

    setIsAuthSubmitting(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: authPassword,
      });
      if (error) throw error;
      setAuthPassword('');
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleSignUp = async () => {
    if (!supabase) {
      setAuthError('Konfigurasi Supabase belum tersedia.');
      return;
    }

    const email = authEmail.trim().toLowerCase();
    const fullName = authFullName.trim();
    if (!fullName) {
      setAuthError('Nama lengkap wajib diisi.');
      return;
    }
    if (!authPhone.trim()) {
      setAuthError('Nomor HP wajib diisi.');
      return;
    }
    if (!PETUGAS_SHIFT_OPTIONS.includes(authShift)) {
      setAuthError('Pilih jadwal shift yang tersedia.');
      return;
    }
    if (!email.endsWith('@gmail.com')) {
      setAuthError('Gunakan alamat Gmail yang valid.');
      return;
    }
    if (authPassword.length < 8) {
      setAuthError('Kata sandi harus memiliki minimal 8 karakter.');
      return;
    }
    if (authPassword !== authConfirmPassword) {
      setAuthError('Ulangan kata sandi tidak sama.');
      return;
    }
    if (!authTermsAccepted) {
      setAuthError('Setujui syarat dan ketentuan untuk membuat akun.');
      return;
    }

    setIsAuthSubmitting(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password: authPassword,
        options: {
          data: {
            full_name: fullName,
            no_hp: authPhone.trim(),
            shift: authShift.trim(),
          },
        },
      });
      if (error) throw error;

      setAuthFullName('');
      setAuthPhone('');
      setAuthShift(DEFAULT_PETUGAS_SHIFT);
      setIsShiftPickerOpen(false);
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthTermsAccepted(false);
      if (data.session) {
        setAuthMode('login');
      } else {
        setAuthMode('login');
        setAuthNotice(
          'Sesi belum dibuat. Matikan Confirm email di Supabase agar pendaftaran langsung masuk. Jika sudah mati, Gmail ini mungkin sudah terdaftar.'
        );
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleAuthModeChange = (mode) => {
    setAuthMode(mode);
    setAuthError('');
    setAuthNotice('');
    setAuthFullName('');
    setAuthPhone('');
    setAuthShift(DEFAULT_PETUGAS_SHIFT);
    setAuthPassword('');
    setAuthConfirmPassword('');
    setAuthTermsAccepted(false);
  };

  const openSidebar = () => {
    isSidebarClosingRef.current = false;
    sidebarTranslateX.stopAnimation();
    sidebarBackdropOpacity.stopAnimation();
    sidebarTranslateX.setValue(-sidebarWidth);
    sidebarBackdropOpacity.setValue(0);
    setIsSidebarOpen(true);

    requestAnimationFrame(() => {
      if (isSidebarClosingRef.current) return;
      Animated.parallel([
        Animated.timing(sidebarTranslateX, {
          toValue: 0,
          duration: 480,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
          useNativeDriver: true,
        }),
        Animated.timing(sidebarBackdropOpacity, {
          toValue: 1,
          duration: 480,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
          useNativeDriver: true,
        }),
      ]).start();
    });
  };

  const closeSidebar = () => {
    if (isSidebarClosingRef.current) return;
    isSidebarClosingRef.current = true;
    sidebarTranslateX.stopAnimation();
    sidebarBackdropOpacity.stopAnimation();
    Animated.parallel([
      Animated.timing(sidebarTranslateX, {
        toValue: -sidebarWidth,
        duration: 480,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }),
      Animated.timing(sidebarBackdropOpacity, {
        toValue: 0,
        duration: 480,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      setIsSidebarOpen(false);
      isSidebarClosingRef.current = false;
    });
  };

  const handleSignOut = async () => {
    if (!supabase) return;

    setSignOutError('');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setIsSidebarOpen(false);
      setBins([]);
      setHasLoadedBins(false);
      setConnectionStatus('connecting');
      setConnectionError('');
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleUpdatePetugasProfile = async ({
    nama,
    noHp,
    shift,
    photoAsset,
  }) => {
    if (!supabase || !petugasProfile) {
      throw new Error('Profil petugas belum tersedia untuk diperbarui.');
    }

    let fotoUrl = petugasProfile.fotoUrl;
    if (photoAsset) {
      const userId = authSession?.user?.id;
      if (!userId) {
        throw new Error('Sesi pengguna tidak tersedia untuk mengunggah foto.');
      }

      const contentType = photoAsset.mimeType || 'image/jpeg';
      const fileResponse = await fetch(photoAsset.uri);
      if (!fileResponse.ok) {
        throw new Error('Foto yang dipilih tidak dapat dibaca untuk diunggah.');
      }
      const imageData = await fileResponse.arrayBuffer();
      if (imageData.byteLength === 0 || imageData.byteLength > 5 * 1024 * 1024) {
        throw new Error('Foto kosong atau melebihi batas ukuran 5 MB.');
      }

      const objectPath = `${userId}/profile-avatar`;
      const { error: uploadError } = await supabase.storage
        .from('petugas-avatars')
        .upload(objectPath, imageData, {
          cacheControl: '0',
          contentType,
          upsert: true,
        });

      if (uploadError) throw uploadError;

      const { data: publicPhoto } = supabase.storage
        .from('petugas-avatars')
        .getPublicUrl(objectPath);
      fotoUrl = `${publicPhoto.publicUrl}?v=${Date.now()}`;
    }

    const profileUpdates = {
      nama,
      no_hp: noHp,
      shift,
    };
    if (photoAsset) profileUpdates.foto_url = fotoUrl;

    const { data, error } = await supabase
      .from('petugas')
      .update(profileUpdates)
      .eq('id', petugasProfile.id)
      .eq('email', petugasProfile.email)
      .select('*')
      .single();

    if (error) throw error;

    const updatedProfile = mapSupabasePetugas(data);
    setPetugasProfile(updatedProfile);

    const { data: updatedBin, error: binError } = await supabase
      .from('tong_sampah')
      .update({ petugas: updatedProfile.nama })
      .eq('id', 'tong_01')
      .select('id')
      .maybeSingle();

    if (binError) throw binError;
    if (updatedBin) {
      setBins((currentBins) =>
        currentBins.map((bin) =>
          bin.id === 'tong_01'
            ? { ...bin, petugas: updatedProfile.nama }
            : bin
        )
      );
    }
  };

  const openAnimatedScreen = (screen) => {
    if (isClosingSubScreenRef.current) return;

    const isSwitchingSubScreen =
      currentScreen === 'Reminder' || currentScreen === 'Profile';
    if (isSwitchingSubScreen) {
      subScreenOpacity.stopAnimation();
      setCurrentScreen(screen);
      return;
    }

    isClosingSubScreenRef.current = false;
    setIsSubScreenClosing(false);
    subScreenOpacity.stopAnimation();
    subScreenOpacity.setValue(0);
    setCurrentScreen(screen);

    requestAnimationFrame(() => {
      Animated.parallel([
        Animated.timing(subScreenOpacity, {
          toValue: 1,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(dashboardScale, {
          toValue: 0.94,
          duration: 360,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
          useNativeDriver: true,
        }),
        Animated.timing(dashboardScrimOpacity, {
          toValue: 0.32,
          duration: 360,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
          useNativeDriver: true,
        }),
      ]).start();
    });
  };

  const openReminderScreen = () => {
    if (currentScreen === 'Reminder' || isClosingSubScreenRef.current) return;
    setReminderBinId(null);
    openAnimatedScreen('Reminder');
  };

  const openProfileScreen = () => {
    if (
      !petugasProfile ||
      petugasStatus !== 'connected' ||
      isClosingSubScreenRef.current
    ) {
      return;
    }
    if (currentScreen === 'Profile') return;
    openAnimatedScreen('Profile');
  };

  const completeSubScreenClose = () => {
    if (!isClosingSubScreenRef.current) return;
    isClosingSubScreenRef.current = false;

    setReminderBinId(null);
    setIsSubScreenClosing(false);
    setCurrentScreen('Dashboard');
  };

  const closeSubScreen = () => {
    if (
      (currentScreen !== 'Reminder' && currentScreen !== 'Profile') ||
      isClosingSubScreenRef.current
    ) {
      return;
    }
    isClosingSubScreenRef.current = true;
    setIsSubScreenClosing(true);

    subScreenOpacity.stopAnimation();
    dashboardScale.stopAnimation();
    dashboardScrimOpacity.stopAnimation();

    Animated.parallel([
      Animated.timing(subScreenOpacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(dashboardScale, {
        toValue: 1,
        duration: 360,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }),
      Animated.timing(dashboardScrimOpacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }),
    ]).start(completeSubScreenClose);
  };

  const openDashboardScreen = () => {
    if (currentScreen === 'Dashboard') {
      closeSidebar();
      return;
    }
    closeSidebar();
    if (isClosingSubScreenRef.current) return;
    closeSubScreen();
  };

  useEffect(() => {
    let fadeOut;
    const loadingAnimation = Animated.loop(
      Animated.timing(splashLoadingProgress, {
        toValue: 1,
        duration: 1100,
        useNativeDriver: true,
      })
    );

    loadingAnimation.start();

    const timer = setTimeout(() => {
      loadingAnimation.stop();
      setHasMinimumStartupDurationElapsed(true);
      fadeOut = Animated.timing(splashOpacity, {
        toValue: 0,
        duration: 400,
        useNativeDriver: true,
      });
      fadeOut.start(({ finished }) => {
        if (finished) setShowStartupAnimation(false);
      });
    }, 2600);

    return () => {
      clearTimeout(timer);
      loadingAnimation.stop();
      if (fadeOut) fadeOut.stop();
    };
  }, [splashLoadingProgress, splashOpacity]);

  // Minta izin notifikasi saat aplikasi pertama kali dibuka
  useEffect(() => {
    registerForPushNotificationsAsync();
  }, []);

  // Ambil data tong dan pantau perubahan melalui Supabase Realtime.
  useEffect(() => {
    if (!supabase || !isAuthenticated) return undefined;

    let active = true;
    let isSubscribed = false;
    let fetchFailed = false;
    let hasReceivedSupabaseData = false;
    setHasLoadedBins(false);
    setConnectionStatus('connecting');
    setMonitoringStatus('waiting');

    const loadBins = async () => {
      try {
        const { data, error } = await supabase
          .from('tong_sampah')
          .select('*')
          .order('id');

        if (!active) return;
        if (error) throw error;

        fetchFailed = false;
        hasReceivedSupabaseData = true;
        setHasLoadedBins(true);
        setBins((currentBins) =>
          (data || []).map((row) => mapSupabaseBin(row, currentBins))
        );
        setConnectionError('');
        setConnectionStatus(isSubscribed ? 'connected' : 'connecting');
        setMonitoringStatus(isSubscribed ? 'online' : 'waiting');
      } catch (error) {
        if (!active) return;
        fetchFailed = true;
        setConnectionStatus('error');
        setConnectionError(formatError(error));
        setMonitoringStatus('offline');
      }
    };

    const channel = supabase
      .channel('tong-sampah-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tong_sampah' },
        (payload) => {
          if (!active) return;
          hasReceivedSupabaseData = true;
          setMonitoringStatus(isSubscribed ? 'online' : 'waiting');

          if (payload.eventType === 'DELETE') {
            const deletedId = String(payload.old.id);
            setBins((currentBins) =>
              currentBins.filter((bin) => bin.id !== deletedId)
            );
            return;
          }

          const updatedBin = mapSupabaseBin(payload.new);
          setBins((currentBins) => {
            const exists = currentBins.some((bin) => bin.id === updatedBin.id);
            return exists
              ? currentBins.map((bin) =>
                  bin.id === updatedBin.id ? mapSupabaseBin(payload.new, currentBins) : bin
                )
              : [...currentBins, updatedBin];
          });
        }
      )
      .subscribe((status, error) => {
        if (!active) return;

        if (status === 'SUBSCRIBED') {
          isSubscribed = true;
          setMonitoringStatus(
            hasReceivedSupabaseData ? 'online' : fetchFailed ? 'offline' : 'waiting'
          );
          if (!fetchFailed) {
            setConnectionStatus('connected');
            setConnectionError('');
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setConnectionStatus('error');
          setMonitoringStatus('offline');
          setConnectionError(
            error && error.message
              ? error.message
              : 'Realtime tidak dapat terhubung.'
          );
        }
      });

    void loadBins();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [isAuthenticated, binsRefreshKey]);

  useEffect(() => {
    if (!supabase || !isAuthenticated) return undefined;

    let active = true;
    setPetugasRealtimeStatus('connecting');
    setPetugasRealtimeError('');
    selectedPetugasIdRef.current = null;
    setPetugasProfile(null);

    const loadPetugasProfile = async () => {
      setPetugasStatus('connecting');
      setPetugasError('');
      try {
        const userEmail = authSession?.user?.email?.trim().toLowerCase();
        if (!userEmail) {
          throw new Error('Email akun tidak tersedia untuk memuat profil petugas.');
        }

        const { data: existingPetugas, error: lookupError } = await supabase
          .from('petugas')
          .select('*')
          .eq('email', userEmail)
          .maybeSingle();

        if (!active) return;
        if (lookupError) throw lookupError;

        let petugasData = existingPetugas;
        if (!petugasData) {
          const metadataName = authSession?.user?.user_metadata?.full_name;
          const nama =
            typeof metadataName === 'string' && metadataName.trim()
              ? metadataName.trim()
              : userEmail.split('@')[0];
          const userMetadata = authSession?.user?.user_metadata;
          const metadataPhone = userMetadata?.no_hp;
          const metadataShift = userMetadata?.shift;
          const noHp =
            typeof metadataPhone === 'string' && metadataPhone.trim()
              ? metadataPhone.trim()
              : '-';
          const shift =
            typeof metadataShift === 'string' && metadataShift.trim()
              ? metadataShift.trim()
              : DEFAULT_PETUGAS_SHIFT;
          const { data, error } = await supabase
            .from('petugas')
            .insert({
              id: `CS-${Math.floor(100 + Math.random() * 900)}`,
              email: userEmail,
              nama,
              jabatan: 'Petugas Lapangan',
              no_hp: noHp,
              shift,
              on_duty: true,
            })
            .select('*')
            .single();

          if (error) throw error;
          petugasData = data;
        } else {
          const userMetadata = authSession?.user?.user_metadata;
          const metadataPhone = userMetadata?.no_hp;
          const metadataShift = userMetadata?.shift;
          const petugasUpdate = { on_duty: true };
          const currentPhone = String(
            existingPetugas.no_hp ?? existingPetugas['no hp'] ?? ''
          ).trim();
          const currentShift = String(existingPetugas.shift ?? '').trim();

          if (
            typeof metadataPhone === 'string' &&
            metadataPhone.trim() &&
            (!currentPhone || currentPhone === '-')
          ) {
            petugasUpdate.no_hp = metadataPhone.trim();
          }
          if (
            typeof metadataShift === 'string' &&
            metadataShift.trim() &&
            (!currentShift || currentShift === DEFAULT_PETUGAS_SHIFT)
          ) {
            petugasUpdate.shift = metadataShift.trim();
          }

          const { data, error } = await supabase
            .from('petugas')
            .update(petugasUpdate)
            .eq('email', userEmail)
            .select('*')
            .single();

          if (error) throw error;
          petugasData = data;
        }

        if (!active) return;
        const profile = mapSupabasePetugas(petugasData);
        selectedPetugasIdRef.current = profile.id;
        setPetugasProfile(profile);

        const { data: updatedBin, error: binError } = await supabase
          .from('tong_sampah')
          .update({ petugas: profile.nama })
          .eq('id', 'tong_01')
          .select('id')
          .maybeSingle();

        if (binError) throw binError;

        if (!active) return;
        if (updatedBin) {
          setBins((currentBins) =>
            currentBins.map((bin) =>
              bin.id === 'tong_01'
                ? { ...bin, petugas: profile.nama }
                : bin
            )
          );
        }
        setPetugasStatus('connected');
      } catch (error) {
        if (!active) return;
        setPetugasError(formatError(error));
        setPetugasStatus(selectedPetugasIdRef.current ? 'connected' : 'error');
      }
    };

    const channel = supabase
      .channel('petugas-profile-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'petugas' },
        (payload) => {
          if (!active) return;

          if (payload.eventType === 'UPDATE') {
            const updatedId = String(payload.new.id);
            if (updatedId === selectedPetugasIdRef.current) {
              const profile = mapSupabasePetugas(payload.new);
              selectedPetugasIdRef.current = profile.id;
              setPetugasProfile(profile);
              setPetugasError('');
              setPetugasStatus('connected');
            }
            return;
          }

          if (payload.eventType === 'INSERT' || payload.eventType === 'DELETE') {
            void loadPetugasProfile();
          }
        }
      )
      .subscribe((status, error) => {
        if (!active) return;

        if (status === 'SUBSCRIBED') {
          setPetugasRealtimeStatus('connected');
          setPetugasRealtimeError('');
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          setPetugasRealtimeStatus('error');
          setPetugasRealtimeError(
            error ? formatError(error) : 'Koneksi Realtime terputus.'
          );
        }
      });

    void loadPetugasProfile();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [authSession, isAuthenticated, petugasRefreshKey]);

  // Pantau perubahan persentase tong sampah -> Trigger Notifikasi jika >= 90%
  useEffect(() => {
    bins.forEach((bin) => {
      if (bin.persentase >= 90 && !notifiedBinsRef.current[bin.id]) {
        triggerTrashNotification(bin);
        notifiedBinsRef.current[bin.id] = true;
      } else if (bin.persentase < 50 && notifiedBinsRef.current[bin.id]) {
        // Reset status notifikasi jika sampah sudah dibuang
        notifiedBinsRef.current[bin.id] = false;
      }
    });
  }, [bins]);

  // Fungsi memunculkan notifikasi ke HP Petugas
  const triggerTrashNotification = async (bin) => {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `🚨 Reminder Tong Penuh (${bin.persentase}%)`,
        body: `Lokasi: ${bin.lokasi}. Petugas (${bin.petugas}) harap segera mengangkut sampah!`,
        sound: true,
        data: { binId: bin.id },
      },
      trigger: null, // Langsung muncul seketika
    });
  };

  // Fungsi Petugas menandai sampah sudah dibuang (Reset ke 0%)
  const handleEmptyBin = (binId, lokasi) => {
    setEmptyBinError('');
    setReminderBinId(binId);
    setPendingEmptyBin({ id: binId, lokasi });
  };

  const openAddBinModal = () => {
    setEditingBinSize(null);
    setNewBinLocation('');
    setNewBinDepth('');
    setAddBinError('');
    setIsAddBinModalOpen(true);
  };

  const openBinSizeModal = (bin) => {
    setEditingBinSize({ id: bin.id, lokasi: bin.lokasi });
    setNewBinDepth(
      bin.tinggi_tong_cm === null || bin.tinggi_tong_cm === undefined
        ? ''
        : String(bin.tinggi_tong_cm)
    );
    setAddBinError('');
    setIsAddBinModalOpen(true);
  };

  const updateTongBinSize = async () => {
    if (!editingBinSize || isAddingBin) return;

    const depthValue = newBinDepth.trim().replace(',', '.');
    const depthCm = Number(depthValue);
    if (!depthValue || !Number.isFinite(depthCm) || depthCm <= 0) {
      setAddBinError('Ukuran tinggi tong harus diisi dalam cm.');
      return;
    }
    if (!isAuthenticated) {
      setAddBinError('Sesi login tidak tersedia untuk mengubah ukuran tong.');
      return;
    }

    setIsAddingBin(true);
    setAddBinError('');
    try {
      const { data, error } = await supabase
        .from('tong_sampah')
        .update({ tinggi_tong_cm: depthCm })
        .eq('id', editingBinSize.id)
        .select('*')
        .single();

      if (error) throw error;
      if (!data) throw new Error('Ukuran tong tidak dikembalikan Supabase.');

      setBins((currentBins) =>
        currentBins.map((bin) =>
          bin.id === editingBinSize.id
            ? mapSupabaseBin(data, currentBins)
            : bin
        )
      );
      setIsAddBinModalOpen(false);
      setEditingBinSize(null);
    } catch (error) {
      setAddBinError(formatError(error));
    } finally {
      setIsAddingBin(false);
    }
  };

  const addTongBin = async () => {
    const lokasi = newBinLocation.trim();
    const depthValue = newBinDepth.trim().replace(',', '.');
    const depthCm = Number(depthValue);
    if (!lokasi) {
      setAddBinError('Nama atau lokasi tong wajib diisi.');
      return;
    }
    if (!depthValue || !Number.isFinite(depthCm) || depthCm <= 0) {
      setAddBinError('Ukuran tinggi tong harus diisi dalam cm.');
      return;
    }
    if (isAddingBin) return;
    if (!isAuthenticated) {
      setAddBinError('Sesi login tidak tersedia untuk menambahkan tong.');
      return;
    }

    setIsAddingBin(true);
    setAddBinError('');
    try {
      const newBin = {
        id: getNextTongId(bins),
        lokasi,
        petugas: petugasProfile?.nama || 'Belum ditentukan',
        persentase: 0,
        tinggi_tong_cm: depthCm,
        jarak_cm: null,
        status_penuh: false,
        last_update: 'Baru saja',
      };
      const { data, error } = await supabase
        .from('tong_sampah')
        .insert(newBin)
        .select('*')
        .single();

      if (error) throw error;
      if (!data) throw new Error('Data tong baru tidak dikembalikan Supabase.');

      setBins((currentBins) => {
        const mappedBin = mapSupabaseBin(data, currentBins);
        return currentBins.some((bin) => bin.id === mappedBin.id)
          ? currentBins.map((bin) =>
              bin.id === mappedBin.id ? mappedBin : bin
            )
          : [...currentBins, mappedBin];
      });
      setReminderBinId(null);
      setIsAddBinModalOpen(false);
    } catch (error) {
      setAddBinError(formatError(error));
    } finally {
      setIsAddingBin(false);
    }
  };

  const requestDeleteBin = (bin) => {
    setDeleteBinError('');
    setPendingDeleteBin({ id: bin.id, lokasi: bin.lokasi });
  };

  const deleteTongBin = async () => {
    if (!pendingDeleteBin || isDeletingBin) return;
    if (!isAuthenticated) {
      setDeleteBinError('Sesi login tidak tersedia untuk menghapus tong.');
      return;
    }

    setIsDeletingBin(true);
    setDeleteBinError('');
    try {
      const { data: existingBin, error: lookupError } = await supabase
        .from('tong_sampah')
        .select('id')
        .eq('id', pendingDeleteBin.id)
        .maybeSingle();

      if (lookupError) throw lookupError;
      if (!existingBin) {
        throw new Error(
          `Tong ${pendingDeleteBin.id} tidak ditemukan atau tidak dapat diakses.`
        );
      }

      const deletedId = pendingDeleteBin.id;
      const { error: deleteError } = await supabase
        .from('tong_sampah')
        .delete()
        .eq('id', deletedId);

      if (deleteError) throw deleteError;

      const { data: remainingBin, error: verificationError } = await supabase
        .from('tong_sampah')
        .select('id')
        .eq('id', deletedId)
        .maybeSingle();

      if (verificationError) throw verificationError;
      if (remainingBin) {
        throw new Error(
          'Supabase menolak penghapusan. Jalankan ulang supabase-access.sql pada proyek Supabase yang digunakan aplikasi.'
        );
      }

      setBins((currentBins) =>
        currentBins.filter((bin) => bin.id !== deletedId)
      );
      setReminderBinId((currentId) =>
        currentId === deletedId ? null : currentId
      );
      delete notifiedBinsRef.current[deletedId];
      setPendingDeleteBin(null);
    } catch (error) {
      setDeleteBinError(formatError(error));
    } finally {
      setIsDeletingBin(false);
    }
  };

  const confirmEmptyBin = async () => {
    if (!pendingEmptyBin || isEmptyingBin) return;

    setIsEmptyingBin(true);
    setEmptyBinError('');

    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('tong_sampah')
          .update({
            persentase: 0,
            jarak_cm: null,
            status_penuh: false,
            last_update: 'Baru saja dibersihkan',
          })
          .eq('id', pendingEmptyBin.id)
          .select('*')
          .maybeSingle();

        if (error) throw error;
        if (!data) {
          throw new Error('Data tong tidak ditemukan atau izin update belum diberikan.');
        }

        setBins((currentBins) =>
          currentBins.map((bin) =>
            bin.id === pendingEmptyBin.id
              ? mapSupabaseBin(data, currentBins)
              : bin
          )
        );
      } else {
        setBins((previousBins) =>
          previousBins.map((bin) =>
            bin.id === pendingEmptyBin.id
              ? {
                  ...bin,
                  persentase: 0,
                  status_penuh: false,
                  lastUpdate: 'Baru saja dibersihkan',
                }
              : bin
          )
        );
      }

      notifiedBinsRef.current[pendingEmptyBin.id] = false;
      setPendingEmptyBin(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setEmptyBinError(`Pengangkutan gagal disimpan: ${message}`);
      if (supabase) {
        setConnectionStatus('error');
        setConnectionError(message);
      }
    } finally {
      setIsEmptyingBin(false);
    }
  };

  const fullBinsCount = bins.filter((b) => b.persentase >= 90).length;
  const sensorCards =
    bins.length > 0
      ? bins
      : [{ id: 'tong_01', persentase: 0, lokasi: 'tong_01 belum tersedia' }];
  const selectedSensorIndex = Math.min(
    activeSensorIndex,
    sensorCards.length - 1
  );
  const sensorCardWidth = Math.max(0, screenWidth - 36);

  useEffect(() => {
    const lastSensorIndex = sensorCards.length - 1;
    const previousIndex = activeSensorIndexRef.current;
    const currentIndex = Math.min(previousIndex, lastSensorIndex);
    activeSensorIndexRef.current = currentIndex;
    setActiveSensorIndex((index) => Math.min(index, lastSensorIndex));

    if (currentIndex !== previousIndex) {
      sensorCarouselRef.current?.scrollTo({
        x: currentIndex * sensorCardWidth,
        animated: false,
      });
    }
  }, [currentScreen, sensorCardWidth, sensorCards.length]);

  // ==========================================================================
  // LAYAR 1: DASHBOARD UTAMA (Adaptasi Layar Kiri Referensi)
  // ==========================================================================
  function renderDashboardScreen() {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0A1D6E" />
        <AppScreenHeader
          title="Dashboard"
          subtitle="Selamat datang di apk monitoring SmartTrashApp"
          onMenuPress={openSidebar}
        />

        {/* Grid Kartu Menu Putih */}
        <ScrollView contentContainerStyle={styles.gridContainer}>
          <View style={styles.sensorCarouselSection}>
            <View style={styles.sensorSelectorHeader}>
              <Text style={styles.sensorSelectorTitle}>Live Sensor Preview</Text>
              {bins.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.sensorSelectorPills}
                >
                  {bins.map((sensor, index) => (
                    <TouchableOpacity
                      key={sensor.id}
                      style={[
                        styles.sensorSelectorPill,
                        index === selectedSensorIndex &&
                          styles.sensorSelectorPillActive,
                      ]}
                      onPress={() => {
                        activeSensorIndexRef.current = index;
                        setActiveSensorIndex(index);
                        sensorCarouselRef.current?.scrollTo({
                          x: index * sensorCardWidth,
                          animated: true,
                        });
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: index === selectedSensorIndex,
                      }}
                      accessibilityLabel={`Pantau ${sensor.id}`}
                    >
                      <Text
                        style={[
                          styles.sensorSelectorPillText,
                          index === selectedSensorIndex &&
                            styles.sensorSelectorPillTextActive,
                        ]}
                      >
                        {sensor.id}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
            </View>
            <ScrollView
              ref={sensorCarouselRef}
              horizontal
              pagingEnabled
              scrollEnabled={sensorCards.length > 1}
              scrollEventThrottle={16}
              showsHorizontalScrollIndicator={false}
              style={styles.sensorCarousel}
              onScroll={(event) => {
                const nextIndex = Math.round(
                  event.nativeEvent.contentOffset.x / sensorCardWidth
                );
                const boundedIndex = Math.max(
                  0,
                  Math.min(nextIndex, sensorCards.length - 1)
                );
                activeSensorIndexRef.current = boundedIndex;
                setActiveSensorIndex((currentIndex) =>
                  currentIndex === boundedIndex ? currentIndex : boundedIndex
                );
              }}
            >
              {sensorCards.map((sensor) => (
                <BinSizePreview
                  key={sensor.id}
                  binId={sensor.id}
                  hasData={bins.length > 0}
                  hasBinDepth={sensor.hasBinDepth}
                  heightCm={sensor.tinggi_tong_cm}
                  percentage={sensor.persentase}
                  location={sensor.lokasi}
                  connectionStatus={connectionStatus}
                  connectionError={connectionError}
                  onPress={openReminderScreen}
                  cardWidth={sensorCardWidth}
                />
              ))}
            </ScrollView>
            {sensorCards.length > 1 ? (
              <View
                style={styles.sensorCarouselPagination}
                accessibilityLabel={`Tong ${selectedSensorIndex + 1} dari ${sensorCards.length}`}
              >
                {sensorCards.map((sensor, index) => (
                  <View
                    key={sensor.id}
                    style={[
                      styles.sensorCarouselDot,
                      index === selectedSensorIndex &&
                        styles.sensorCarouselDotActive,
                    ]}
                  />
                ))}
              </View>
            ) : null}
          </View>

          <PetugasProfileCard
            profile={petugasProfile}
            status={petugasStatus}
            error={petugasError}
            realtimeStatus={petugasRealtimeStatus}
            realtimeError={petugasRealtimeError}
            onRetry={() => setPetugasRefreshKey((key) => key + 1)}
            onPress={openProfileScreen}
          />

        </ScrollView>

        <Modal
          visible={isSidebarOpen}
          transparent
          animationType="none"
          onRequestClose={closeSidebar}
        >
          <View style={styles.sidebarOverlay}>
            <Animated.View
              style={[
                styles.sidebarBackdrop,
                { opacity: sidebarBackdropOpacity },
              ]}
            >
              <TouchableOpacity
                style={StyleSheet.absoluteFill}
                activeOpacity={1}
                onPress={closeSidebar}
              />
            </Animated.View>
            <Animated.View
              style={[
                styles.sidebar,
                { transform: [{ translateX: sidebarTranslateX }] },
              ]}
            >
              <View style={styles.sidebarHeader}>
                <View style={styles.sidebarBrandRow}>
                  <View style={styles.sidebarBrandIcon}>
                    <Image
                      source={require('./assets/images/smarttrash-logo-transparent.png')}
                      resizeMode="contain"
                      style={styles.sidebarBrandImage}
                    />
                  </View>
                  <Text style={styles.sidebarBrandName}>SmartTrashApp</Text>
                  <TouchableOpacity
                    style={styles.sidebarCloseButton}
                    onPress={closeSidebar}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Tutup menu"
                  >
                    <Ionicons name="close" size={21} color="#0A1D6E" />
                  </TouchableOpacity>
                </View>

                <View style={styles.sidebarProfile}>
                  <View style={styles.sidebarAvatar}>
                    {petugasProfile?.fotoUrl ? (
                      <Image
                        source={{ uri: petugasProfile.fotoUrl }}
                        style={styles.sidebarAvatarImage}
                      />
                    ) : (
                      <Ionicons name="person" size={25} color="#FFB300" />
                    )}
                  </View>
                  <View style={styles.sidebarIdentity}>
                    <Text style={styles.sidebarEyebrow}>AKUN PETUGAS</Text>
                    <Text style={styles.sidebarTitle} numberOfLines={1}>
                      {petugasProfile?.nama || 'Petugas'}
                    </Text>
                    <Text style={styles.sidebarAccount} numberOfLines={1}>
                      {authSession?.user?.email || ''}
                    </Text>
                  </View>
                </View>

                <View style={styles.sidebarDutyBadge}>
                  <View style={styles.sidebarDutyDot} />
                  <Text style={styles.sidebarDutyText}>
                    {petugasProfile?.onDuty || 'Status belum tersedia'}
                  </Text>
                </View>
              </View>

              <ScrollView
                style={styles.sidebarMenuScroll}
                contentContainerStyle={styles.sidebarMenuContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.sidebarSectionTitle}>MENU UTAMA</Text>
                <TouchableOpacity
                  style={[
                    styles.sidebarMenuItem,
                    currentScreen === 'Dashboard' &&
                      styles.sidebarMenuItemActive,
                  ]}
                  onPress={openDashboardScreen}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: currentScreen === 'Dashboard' }}
                  accessibilityLabel="Dashboard"
                >
                  <View
                    style={[
                      styles.sidebarIconBox,
                      currentScreen === 'Dashboard' &&
                        styles.sidebarIconBoxActive,
                    ]}
                  >
                    <Ionicons
                      name="grid-outline"
                      size={20}
                      color={currentScreen === 'Dashboard' ? '#FFFFFF' : '#0A1D6E'}
                    />
                  </View>
                  <View style={styles.sidebarMenuText}>
                    <Text
                      style={[
                        styles.sidebarMenuTitle,
                        currentScreen === 'Dashboard' &&
                          styles.sidebarMenuTitleActive,
                      ]}
                    >
                      Dashboard
                    </Text>
                    <Text
                      style={[
                        styles.sidebarMenuSubtitle,
                        currentScreen === 'Dashboard' &&
                          styles.sidebarMenuSubtitleActive,
                      ]}
                    >
                      Ringkasan pemantauan
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color={currentScreen === 'Dashboard' ? '#FFFFFF' : '#9AA6BD'}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.sidebarMenuItem,
                    currentScreen === 'Profile' &&
                      styles.sidebarMenuItemActive,
                  ]}
                  onPress={() => {
                    closeSidebar();
                    openProfileScreen();
                  }}
                  disabled={!petugasProfile || petugasStatus !== 'connected'}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: currentScreen === 'Profile' }}
                  accessibilityLabel="Detail Profil"
                >
                  <View
                    style={[
                      styles.sidebarIconBox,
                      currentScreen === 'Profile'
                        ? styles.sidebarIconBoxActive
                        : styles.sidebarProfileIconBox,
                    ]}
                  >
                    <Ionicons
                      name={
                        currentScreen === 'Profile'
                          ? 'person'
                          : 'person-outline'
                      }
                      size={20}
                      color={
                        currentScreen === 'Profile' ? '#FFFFFF' : '#0A1D6E'
                      }
                    />
                  </View>
                  <View style={styles.sidebarMenuText}>
                    <Text
                      style={[
                        styles.sidebarMenuTitle,
                        currentScreen === 'Profile' &&
                          styles.sidebarMenuTitleActive,
                      ]}
                    >
                      Detail Profil
                    </Text>
                    <Text
                      style={[
                        styles.sidebarMenuSubtitle,
                        currentScreen === 'Profile' &&
                          styles.sidebarMenuSubtitleActive,
                      ]}
                    >
                      Data petugas
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color={
                      currentScreen === 'Profile' ? '#FFFFFF' : '#9AA6BD'
                    }
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.sidebarMenuItem,
                    currentScreen === 'Reminder' &&
                      styles.sidebarMenuItemActive,
                  ]}
                  onPress={() => {
                    closeSidebar();
                    openReminderScreen();
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: currentScreen === 'Reminder' }}
                  accessibilityLabel="Wajib Dibuang"
                >
                  <View
                    style={[
                      styles.sidebarIconBox,
                      currentScreen === 'Reminder'
                        ? styles.sidebarIconBoxActive
                        : styles.sidebarReminderIconBox,
                    ]}
                  >
                    <Ionicons
                      name={
                        currentScreen === 'Reminder'
                          ? 'alert-circle'
                          : 'alert-circle-outline'
                      }
                      size={20}
                      color={
                        currentScreen === 'Reminder' ? '#FFFFFF' : '#D64A3A'
                      }
                    />
                  </View>
                  <View style={styles.sidebarMenuText}>
                    <Text
                      style={[
                        styles.sidebarMenuTitle,
                        currentScreen === 'Reminder' &&
                          styles.sidebarMenuTitleActive,
                      ]}
                    >
                      Wajib Dibuang
                    </Text>
                    <Text
                      style={[
                        styles.sidebarMenuSubtitle,
                        currentScreen === 'Reminder' &&
                          styles.sidebarMenuSubtitleActive,
                      ]}
                    >
                      {fullBinsCount > 0
                        ? `${fullBinsCount} tong perlu diangkut`
                        : 'Tidak ada tong penuh'}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color={
                      currentScreen === 'Reminder' ? '#FFFFFF' : '#9AA6BD'
                    }
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.sidebarMenuItem}
                  onPress={() => {
                    closeSidebar();
                    openWifiSetup();
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Pengaturan Wi-Fi per perangkat"
                >
                  <View style={[styles.sidebarIconBox, styles.wifiSetupIconBox]}>
                    <Ionicons name="wifi-outline" size={20} color="#0A1D6E" />
                  </View>
                  <View style={styles.sidebarMenuText}>
                    <Text style={styles.sidebarMenuTitle}>
                      Pengaturan Wi-Fi
                    </Text>
                    <Text style={styles.sidebarMenuSubtitle}>
                      Atur Wi-Fi setiap perangkat
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color="#9AA6BD"
                  />
                </TouchableOpacity>
              </ScrollView>

              <View style={styles.sidebarFooter}>
                {signOutError ? (
                  <Text style={styles.authError}>{signOutError}</Text>
                ) : null}
                <TouchableOpacity
                  style={styles.sidebarLogoutButton}
                  onPress={handleSignOut}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Keluar dari akun"
                >
                  <View style={styles.sidebarLogoutIcon}>
                    <Ionicons
                      name="log-out-outline"
                      size={20}
                      color="#C43F3F"
                    />
                  </View>
                  <View style={styles.sidebarMenuText}>
                    <Text style={styles.sidebarLogoutTitle}>Keluar</Text>
                    <Text style={styles.sidebarLogoutSubtitle}>
                      Keluar dari akun
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  // ==========================================================================
  // LAYAR 2: DAFTAR REMINDER TONG SAMPAH (Adaptasi Layar Tengah Referensi)
  // ==========================================================================
  function renderReminderScreen(onMenuPress) {
    const sortedBins = [...bins].sort((a, b) => b.persentase - a.persentase);
    const selectedBin = reminderBinId
      ? sortedBins.find((bin) => bin.id === reminderBinId)
      : null;
    const visibleBins = selectedBin ? [selectedBin] : sortedBins;

    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0A1D6E" />
        <AppScreenHeader
          title="Wajib Dibuang"
          subtitle="Pantau tong yang perlu segera diangkut"
          onMenuPress={onMenuPress}
        />

        <ScrollView contentContainerStyle={styles.listScroll}>
          <TouchableOpacity
            style={styles.addBinButton}
            onPress={openAddBinModal}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Tambah tong sampah"
          >
            <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
            <Text style={styles.addBinButtonText}>Tambah Tong Sampah</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.addBinButton, styles.wifiSetupListButton]}
            onPress={openWifiSetup}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Pengaturan Wi-Fi per perangkat"
          >
            <Ionicons name="wifi-outline" size={20} color="#FFFFFF" />
            <Text style={styles.addBinButtonText}>
              Pengaturan Wi-Fi
            </Text>
          </TouchableOpacity>

          {visibleBins.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="trash-outline" size={34} color="#8A94A6" />
              <Text style={styles.emptyStateTitle}>
                {connectionStatus === 'error'
                  ? 'Gagal memuat data tong'
                  : 'Belum ada data tong'}
              </Text>
              <Text style={styles.emptyStateMessage}>
                {connectionStatus === 'error'
                  ? connectionError
                  : 'Tambahkan data ke tabel Supabase tong_sampah untuk mulai memantau.'}
              </Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={() => setBinsRefreshKey((key) => key + 1)}
              >
                <Text style={styles.retryButtonText}>Coba lagi</Text>
              </TouchableOpacity>
            </View>
          ) : (
            visibleBins.map((item) => {
              const isFull = item.persentase >= 90;
              const isWarning = item.persentase >= 75 && item.persentase < 90;
              const badgeColor = isFull ? '#E53935' : isWarning ? '#FFB300' : '#43A047';

              return (
                <View key={item.id} style={styles.binCard}>
                  <View style={styles.binCardLeft}>
                    <View style={[styles.trashAvatar, { backgroundColor: `${badgeColor}20` }]}>
                      <Ionicons name="trash-bin" size={24} color={badgeColor} />
                    </View>
                    <View style={styles.binInfo}>
                      <View style={styles.binLocationRow}>
                        <Text style={styles.binLocation} numberOfLines={2}>
                          {item.lokasi}
                        </Text>
                        <TouchableOpacity
                          style={styles.binEditButton}
                          onPress={() => openBinSizeModal(item)}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit tinggi tong ${item.lokasi}`}
                        >
                          <Ionicons
                            name="create-outline"
                            size={16}
                            color="#0A1D6E"
                          />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.binDeleteButton}
                          onPress={() => requestDeleteBin(item)}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel={`Hapus tong ${item.lokasi}`}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={16}
                            color="#C43F3F"
                          />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.binStaff}>Petugas: {item.petugas}</Text>
                      <Text style={styles.binTime}>Update: {item.lastUpdate}</Text>

                      {/* Progress Bar Kapasitas */}
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            { width: `${item.persentase}%`, backgroundColor: badgeColor },
                          ]}
                        />
                      </View>
                    </View>
                  </View>

                  <View style={styles.binCardRight}>
                    <View style={[styles.percentBadge, { backgroundColor: badgeColor }]}>
                      <Text style={styles.percentText}>{item.persentase}%</Text>
                    </View>

                    {isFull && (
                      <TouchableOpacity
                        style={styles.emptyBtn}
                        onPress={() => handleEmptyBin(item.id, item.lokasi)}
                      >
                        <Text style={styles.emptyBtnText}>Angkut</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        <Modal
          visible={pendingEmptyBin !== null}
          transparent
          animationType="none"
          onRequestClose={() => {
            if (!isEmptyingBin) setPendingEmptyBin(null);
          }}
        >
          <View style={styles.confirmOverlay}>
            <TouchableOpacity
              style={styles.confirmBackdrop}
              activeOpacity={1}
              disabled={isEmptyingBin}
              onPress={() => setPendingEmptyBin(null)}
            />
            <View style={styles.confirmDialog}>
              <View style={styles.confirmIcon}>
                <Ionicons name="trash-bin" size={24} color="#0A1D6E" />
              </View>
              <Text style={styles.confirmTitle}>Konfirmasi Pengangkutan</Text>
              <Text style={styles.confirmMessage}>
                Tandai tong sampah di "{pendingEmptyBin ? pendingEmptyBin.lokasi : ''}" sudah dikosongkan?
              </Text>

              {emptyBinError ? (
                <Text style={styles.confirmError}>{emptyBinError}</Text>
              ) : null}

              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.confirmCancelButton}
                  disabled={isEmptyingBin}
                  onPress={() => setPendingEmptyBin(null)}
                >
                  <Text style={styles.confirmCancelText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmSubmitButton,
                    isEmptyingBin && styles.confirmSubmitDisabled,
                  ]}
                  disabled={isEmptyingBin}
                  onPress={confirmEmptyBin}
                >
                  <Text style={styles.confirmSubmitText}>
                    {isEmptyingBin ? 'Menyimpan...' : 'Sudah Dibuang'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        <Modal
          visible={isAddBinModalOpen}
          transparent
          animationType="none"
          onRequestClose={() => {
            if (!isAddingBin) setIsAddBinModalOpen(false);
          }}
        >
          <View style={styles.confirmOverlay}>
            <TouchableOpacity
              style={styles.confirmBackdrop}
              activeOpacity={1}
              disabled={isAddingBin}
              onPress={() => setIsAddBinModalOpen(false)}
            />
            <View style={styles.confirmDialog}>
              <View style={styles.confirmIcon}>
                <Ionicons name="add" size={26} color="#0A1D6E" />
              </View>
              <Text style={styles.confirmTitle}>
                {editingBinSize ? 'Ubah Ukuran Tong' : 'Tambah Tong Sampah'}
              </Text>
              <Text style={styles.confirmMessage}>
                {editingBinSize
                  ? `Masukkan tinggi total tong "${editingBinSize.lokasi}" dalam cm.`
                  : 'Isi nama lokasi dan tinggi total tong dalam cm. Ukuran dimasukkan secara manual, bukan dari sensor. ID tong dibuat otomatis.'}
              </Text>
              {!editingBinSize ? (
                <TextInput
                  style={styles.binFormInput}
                  value={newBinLocation}
                  onChangeText={setNewBinLocation}
                  placeholder="Contoh: Rumah"
                  placeholderTextColor="#8A94A6"
                  autoCapitalize="words"
                  maxLength={80}
                  editable={!isAddingBin}
                  returnKeyType="next"
                  onSubmitEditing={() => newBinDepthInputRef.current?.focus()}
                  accessibilityLabel="Nama lokasi tong sampah"
                />
              ) : null}
              <TextInput
                ref={newBinDepthInputRef}
                style={styles.binFormInput}
                value={newBinDepth}
                onChangeText={setNewBinDepth}
                placeholder="Tinggi tong sampah (cm)"
                placeholderTextColor="#8A94A6"
                keyboardType="decimal-pad"
                maxLength={8}
                editable={!isAddingBin}
                returnKeyType="done"
                onSubmitEditing={
                  editingBinSize ? updateTongBinSize : addTongBin
                }
                accessibilityLabel="Tinggi tong sampah dalam sentimeter"
              />
              {addBinError ? (
                <Text style={styles.confirmError}>{addBinError}</Text>
              ) : null}
              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.confirmCancelButton}
                  disabled={isAddingBin}
                  onPress={() => setIsAddBinModalOpen(false)}
                >
                  <Text style={styles.confirmCancelText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmSubmitButton,
                    isAddingBin && styles.confirmSubmitDisabled,
                  ]}
                  disabled={isAddingBin}
                  onPress={editingBinSize ? updateTongBinSize : addTongBin}
                >
                  <Text style={styles.confirmSubmitText}>
                    {isAddingBin
                      ? 'Menyimpan...'
                      : editingBinSize
                        ? 'Simpan'
                        : 'Tambah'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        <Modal
          visible={pendingDeleteBin !== null}
          transparent
          animationType="none"
          onRequestClose={() => {
            if (!isDeletingBin) setPendingDeleteBin(null);
          }}
        >
          <View style={styles.confirmOverlay}>
            <TouchableOpacity
              style={styles.confirmBackdrop}
              activeOpacity={1}
              disabled={isDeletingBin}
              onPress={() => setPendingDeleteBin(null)}
            />
            <View style={styles.confirmDialog}>
              <View style={[styles.confirmIcon, styles.deleteBinConfirmIcon]}>
                <Ionicons name="trash-outline" size={23} color="#C43F3F" />
              </View>
              <Text style={styles.confirmTitle}>Hapus Tong Sampah?</Text>
              <Text style={styles.confirmMessage}>
                Tong "{pendingDeleteBin?.lokasi}" akan dihapus permanen dari
                Supabase.
              </Text>
              {deleteBinError ? (
                <Text style={styles.confirmError}>{deleteBinError}</Text>
              ) : null}
              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.confirmCancelButton}
                  disabled={isDeletingBin}
                  onPress={() => setPendingDeleteBin(null)}
                >
                  <Text style={styles.confirmCancelText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmSubmitButton,
                    styles.deleteBinConfirmButton,
                    isDeletingBin && styles.confirmSubmitDisabled,
                  ]}
                  disabled={isDeletingBin}
                  onPress={deleteTongBin}
                >
                  <Text style={styles.confirmSubmitText}>
                    {isDeletingBin ? 'Menghapus...' : 'Hapus'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  if (authLoading || !hasMinimumStartupDurationElapsed) {
    return (
      <View style={styles.startupOverlay}>
        <StatusBar barStyle="light-content" backgroundColor="#0B1932" />
        <Image
          source={require('./assets/images/smarttrash-logo-transparent.png')}
          resizeMode="contain"
          style={styles.startupLogo}
        />
        <Text style={styles.startupTitle}>SmartTrashApp</Text>
        <Text style={styles.startupSubtitle}>Monitoring sampah lebih mudah</Text>
        <View style={styles.startupLoadingTrack}>
          <Animated.View
            style={[
              styles.startupLoadingLine,
              {
                transform: [
                  {
                    translateX: splashLoadingProgress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-30, 130],
                    }),
                  },
                  { rotate: '-25deg' },
                ],
              },
            ]}
          />
        </View>
        <Text style={styles.startupLoadingText}>Memuat...</Text>
      </View>
    );
  }

  if (!authSession) {
    return (
      <SupabaseLoginScreen
        mode={authMode}
        onModeChange={handleAuthModeChange}
        fullName={authFullName}
        onFullNameChange={setAuthFullName}
        phone={authPhone}
        onPhoneChange={setAuthPhone}
        shift={authShift}
        onShiftChange={setAuthShift}
        isShiftPickerOpen={isShiftPickerOpen}
        onShiftPickerToggle={() => setIsShiftPickerOpen((open) => !open)}
        onShiftPickerClose={() => setIsShiftPickerOpen(false)}
        email={authEmail}
        onEmailChange={setAuthEmail}
        password={authPassword}
        onPasswordChange={setAuthPassword}
        confirmPassword={authConfirmPassword}
        onConfirmPasswordChange={setAuthConfirmPassword}
        termsAccepted={authTermsAccepted}
        onTermsToggle={() => setAuthTermsAccepted((accepted) => !accepted)}
        error={authError}
        notice={authNotice}
        isLoading={isAuthSubmitting}
        onSubmit={authMode === 'signup' ? handleSignUp : handleSignIn}
      />
    );
  }

  return (
    <View style={styles.appRoot}>
      <Animated.View
        style={[
          styles.dashboardLayer,
          { transform: [{ scale: dashboardScale }] },
        ]}
        pointerEvents={isSubScreenVisible ? 'none' : 'auto'}
      >
        {renderDashboardScreen()}
        {isSubScreenVisible && (
          <Animated.View
            pointerEvents="none"
            style={[styles.dashboardScrim, { opacity: dashboardScrimOpacity }]}
          />
        )}
      </Animated.View>

      {isSubScreenVisible && (
        <Animated.View
          style={[
            styles.subScreenLayer,
            { opacity: subScreenOpacity },
          ]}
        >
          {currentScreen === 'Profile' && petugasProfile ? (
            <PetugasProfileScreen
              profile={petugasProfile}
              onMenuPress={openSidebar}
              onSave={handleUpdatePetugasProfile}
            />
          ) : (
            renderReminderScreen(openSidebar)
          )}
        </Animated.View>
      )}

      <Modal
        visible={isWifiSetupOpen}
        animationType="slide"
        onRequestClose={closeWifiSetup}
      >
        <SafeAreaView style={styles.wifiSetupScreen}>
          <StatusBar barStyle="light-content" backgroundColor="#0A1D6E" />
          <View style={styles.wifiSetupHeader}>
            <View style={styles.wifiSetupHeaderText}>
              <Text style={styles.wifiSetupTitle}>Pengaturan Wi-Fi</Text>
              <Text style={styles.wifiSetupSubtitle}>
                {wifiScreenMode === 'devices'
                  ? 'Pilih perangkat yang ingin dikonfigurasi'
                  : `Perangkat ${selectedWifiDeviceId}`}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.wifiSetupCloseButton}
              onPress={closeWifiSetup}
              accessibilityRole="button"
              accessibilityLabel="Kembali ke halaman monitoring"
            >
              <Ionicons name="close" size={23} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.wifiConnectionSummary}>
            {wifiScreenMode !== 'devices' ? (
              <>
                <View style={styles.wifiConnectionSummaryHeading}>
                  <Ionicons name="wifi-outline" size={20} color="#0A1D6E" />
                  <Text style={styles.wifiConnectionSummaryTitle}>
                    Status Koneksi {selectedWifiDeviceId}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.wifiConnectionSummaryStatus,
                    wifiConnectionStatus === 'connected' &&
                      styles.wifiConnectionSummaryStatusVerified,
                    (wifiConnectionStatus === 'connecting' ||
                      wifiConnectionStatus === 'timeout') &&
                      styles.wifiConnectionSummaryStatusWaiting,
                  ]}
                >
                  {wifiConnectionStatus === 'connected'
                    ? `Wi-Fi berhasil terhubung ke ${wifiStatus?.ssid || wifiSelectedSsid || wifiManualSsid}.`
                    : wifiConnectionStatus === 'connecting'
                      ? 'Menghubungkan perangkat ke jaringan Wi-Fi...'
                      : wifiConnectionStatus === 'failed'
                        ? 'Koneksi Wi-Fi gagal. Periksa password atau status perangkat.'
                        : wifiConnectionStatus === 'timeout'
                          ? 'Status koneksi belum terverifikasi; password belum tentu salah.'
                          : 'Belum memulai verifikasi koneksi Wi-Fi.'}
                </Text>
                <Text style={styles.wifiConnectionSummaryLastUpdate}>
                  Monitoring Supabase:{' '}
                  {monitoringStatus === 'online'
                    ? 'Online — data terbaru diterima'
                    : monitoringStatus === 'offline'
                      ? 'Offline — menunggu jaringan internet'
                      : 'Menunggu data terbaru'}
                </Text>
                <Text style={styles.wifiConnectionSummaryLastUpdate}>
                  last_update: {wifiDeviceLastUpdate === null ? 'Belum ada data' : String(wifiDeviceLastUpdate)}
                </Text>
                {monitoringStatus === 'offline' ? (
                  <Text style={styles.wifiSetupError}>
                    Realtime Supabase belum tersambung; status Wi-Fi tetap mengikuti REST API perangkat.
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={styles.wifiConnectionSummaryTitle}>
                {bins.length} perangkat terdaftar
              </Text>
            )}
          </View>

          <View style={styles.wifiSetupContent}>
            {wifiScreenMode === 'devices' ? (
              <ScrollView
                contentContainerStyle={styles.wifiSetupScroll}
                showsVerticalScrollIndicator={false}
              >
                {bins.length === 0 ? (
                  <View style={styles.wifiSetupCard}>
                    <Text style={styles.wifiSetupInfo}>
                      {hasLoadedBins
                        ? 'Belum ada perangkat tong terdaftar di Supabase.'
                        : 'Memuat daftar perangkat...'}
                    </Text>
                  </View>
                ) : (
                  bins.map((bin) => (
                    <TouchableOpacity
                      key={bin.id}
                      style={styles.wifiDeviceButton}
                      onPress={() => selectWifiDevice(bin)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`Atur Wi-Fi ${bin.id}`}
                    >
                      <View style={styles.wifiDeviceIcon}>
                        <Ionicons name="wifi-outline" size={21} color="#0A1D6E" />
                      </View>
                      <View style={styles.wifiDeviceDetails}>
                        <Text style={styles.wifiDeviceName}>{bin.id}</Text>
                        <Text style={styles.wifiDeviceLocation}>{bin.lokasi}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={19} color="#73809A" />
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            ) : wifiScreenMode === 'menu' ? (
              <ScrollView
                contentContainerStyle={styles.wifiSetupScroll}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.wifiSetupCard}>
                  <Text style={styles.wifiSetupCardTitle}>Informasi Perangkat</Text>
                  <Text style={styles.wifiSetupInfo}>
                    Device ID: {wifiDeviceInfo?.device_id || selectedWifiDeviceId}
                  </Text>
                  <Text style={styles.wifiSetupInfo}>
                    API: v{wifiDeviceInfo?.api_version ?? 1} | Alamat: {wifiBaseUrl}
                  </Text>
                  {wifiStatus ? (
                    <>
                      <Text style={styles.wifiSetupInfo}>
                        SSID aktif: {wifiStatus.ssid || wifiStatus.active_ssid || 'Belum terhubung'}
                      </Text>
                      <Text style={styles.wifiSetupInfo}>
                        IP: {wifiStatus.ip || wifiStatus.ip_address || 'Tidak tersedia'}
                      </Text>
                      <Text style={styles.wifiSetupInfo}>
                        RSSI: {wifiStatus.rssi ?? 'Tidak tersedia'}
                      </Text>
                    </>
                  ) : null}
                  {wifiLoading === 'info' ? (
                    <ActivityIndicator size="small" color="#0A1D6E" />
                  ) : null}
                </View>

                <View style={styles.wifiMenuAdminCard}>
                  <Text style={styles.wifiSetupCardTitle}>Alamat Perangkat</Text>
                  <TextInput
                    style={styles.wifiFormInput}
                    value={wifiAddressInput}
                    onChangeText={setWifiAddressInput}
                    placeholder="http://192.168.1.50"
                    placeholderTextColor="#8A94A6"
                    autoCapitalize="none"
                    keyboardType="url"
                    accessibilityLabel={`Alamat lokal ${selectedWifiDeviceId}`}
                  />
                  <TouchableOpacity
                    style={styles.wifiPrimaryButton}
                    onPress={saveWifiDeviceAddress}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    disabled={wifiLoading === 'info'}
                  >
                    <Text style={styles.wifiPrimaryButtonText}>
                      {wifiLoading === 'info' ? 'Memeriksa Alamat...' : 'Simpan & Periksa Perangkat'}
                    </Text>
                  </TouchableOpacity>
                  <Text style={styles.wifiSetupInfo}>
                    Alamat disimpan lokal per perangkat. Pastikan Device ID API cocok sebelum mengubah jaringan.
                  </Text>
                </View>

                <View style={styles.wifiMenuAdminCard}>
                  <Text style={styles.wifiSetupCardTitle}>Autentikasi Firmware</Text>
                  <TextInput
                    style={styles.wifiFormInput}
                    value={wifiAdminPassword}
                    onChangeText={setWifiAdminPassword}
                    placeholder="Password admin firmware"
                    placeholderTextColor="#8A94A6"
                    secureTextEntry={!wifiShowPassword}
                    autoCapitalize="none"
                    accessibilityLabel="Password autentikasi admin firmware"
                  />
                </View>

                <TouchableOpacity
                  style={styles.wifiMenuButton}
                  onPress={beginWifiHotspotSetup}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  disabled={wifiLoading === 'setup'}
                >
                  <Ionicons name="wifi-outline" size={21} color="#0A1D6E" />
                  <Text style={styles.wifiMenuButtonText}>
                    {wifiLoading === 'setup' ? 'Mengaktifkan Hotspot...' : 'Ganti Jaringan Wi-Fi'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.wifiMenuButton}
                  onPress={openWifiSettings}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name="phone-portrait-outline"
                    size={21}
                    color="#0A1D6E"
                  />
                  <Text style={styles.wifiMenuButtonText}>
                    Buka Pengaturan Wi-Fi HP
                  </Text>
                </TouchableOpacity>
                <Text style={styles.wifiSetupInfo}>
                  Setelah hotspot aktif, sambungkan HP ke SmartTrashBin-Setup.
                  Password router tidak disimpan ke Supabase atau log aplikasi.
                </Text>
                {wifiError ? (
                  <Text style={styles.wifiSetupError}>{wifiError}</Text>
                ) : null}
                <TouchableOpacity
                  style={styles.wifiBackButton}
                  onPress={() => setWifiScreenMode('devices')}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Text style={styles.wifiBackButtonText}>Pilih Perangkat Lain</Text>
                </TouchableOpacity>
              </ScrollView>
            ) : (
              <ScrollView
                contentContainerStyle={styles.wifiSetupScroll}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.wifiSetupCard}>
                  <Text style={styles.wifiSetupCardTitle}>
                    Pilih Jaringan Wi-Fi
                  </Text>
                  <Text style={styles.wifiSetupInfo}>
                    Sambungkan HP ke <Text style={styles.wifiSetupEmphasis}>SmartTrashBin-Setup</Text>,
                    lalu pindai jaringan dari API perangkat.
                  </Text>
                  <TouchableOpacity
                    style={styles.wifiMenuButton}
                    onPress={openWifiSettings}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                  >
                    <Ionicons
                      name="settings-outline"
                      size={20}
                      color="#0A1D6E"
                    />
                    <Text style={styles.wifiMenuButtonText}>
                      Buka Pengaturan Wi-Fi HP
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.wifiMenuButton}
                    onPress={() => scanWifiNetworks(WIFI_PORTAL_URL)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    disabled={wifiLoading === 'scan'}
                  >
                    <Ionicons
                      name="refresh-outline"
                      size={20}
                      color="#0A1D6E"
                    />
                    <Text style={styles.wifiMenuButtonText}>
                      {wifiLoading === 'scan' ? 'Memindai...' : 'Pindai Jaringan'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {wifiNetworks.map((network) => (
                  <TouchableOpacity
                    key={`${network.ssid}-${network.rssi}`}
                    style={[
                      styles.wifiNetworkButton,
                      wifiSelectedSsid === network.ssid && styles.wifiNetworkButtonSelected,
                    ]}
                    onPress={() => {
                      setWifiSelectedSsid(network.ssid || '');
                      setWifiManualSsid('');
                    }}
                    activeOpacity={0.85}
                  >
                    <Ionicons
                      name={network.secured ? 'lock-closed-outline' : 'wifi-outline'}
                      size={18}
                      color="#0A1D6E"
                    />
                    <Text style={styles.wifiNetworkName}>{network.ssid || '(SSID tersembunyi)'}</Text>
                    <Text style={styles.wifiNetworkRssi}>{network.rssi} dBm</Text>
                  </TouchableOpacity>
                ))}

                <View style={styles.wifiSetupCard}>
                  <Text style={styles.wifiSetupCardTitle}>Detail Koneksi</Text>
                  <TextInput
                    style={styles.wifiFormInput}
                    value={wifiManualSsid}
                    onChangeText={(value) => {
                      setWifiManualSsid(value);
                      if (value) setWifiSelectedSsid('');
                    }}
                    placeholder="SSID manual"
                    placeholderTextColor="#8A94A6"
                    autoCapitalize="none"
                    accessibilityLabel="SSID manual"
                  />
                  <View style={styles.wifiPasswordRow}>
                    <TextInput
                      style={[styles.wifiFormInput, styles.wifiPasswordInput]}
                      value={wifiRouterPassword}
                      onChangeText={setWifiRouterPassword}
                      placeholder="Password Wi-Fi router"
                      placeholderTextColor="#8A94A6"
                      secureTextEntry={!wifiShowPassword}
                      autoCapitalize="none"
                      accessibilityLabel="Password Wi-Fi router"
                    />
                    <TouchableOpacity
                      style={styles.wifiPasswordToggle}
                      onPress={() => setWifiShowPassword((visible) => !visible)}
                      accessibilityRole="button"
                    >
                      <Ionicons
                        name={wifiShowPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color="#0A1D6E"
                      />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={styles.wifiPrimaryButton}
                    onPress={connectWifiNetwork}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    disabled={wifiLoading === 'connect'}
                  >
                    {wifiLoading === 'connect' ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.wifiPrimaryButtonText}>Simpan & Hubungkan</Text>
                    )}
                  </TouchableOpacity>
                </View>

                {wifiError ? (
                  <Text style={styles.wifiSetupError}>{wifiError}</Text>
                ) : null}
                <TouchableOpacity
                  style={styles.wifiBackButton}
                  onPress={() => setWifiScreenMode('menu')}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Text style={styles.wifiBackButtonText}>
                    Kembali ke Pengaturan Wi-Fi
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>

          <TouchableOpacity
            style={styles.wifiMonitoringButton}
            onPress={closeWifiSetup}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Ionicons name="arrow-back-outline" size={18} color="#FFFFFF" />
            <Text style={styles.wifiMonitoringButtonText}>
              Kembali ke Halaman Monitoring
            </Text>
          </TouchableOpacity>
        </SafeAreaView>
      </Modal>

      {isAuthenticated && !showStartupAnimation && (
        <View style={styles.bottomNavigationLayer} pointerEvents="box-none">
          <BottomNavigation
            activeScreen={currentScreen}
            onNavigate={(screen) => {
              if (screen === 'Dashboard') openDashboardScreen();
              if (screen === 'Profile') openProfileScreen();
              if (screen === 'Reminder') openReminderScreen();
            }}
          />
        </View>
      )}

      {showStartupAnimation && (
        <Animated.View style={[styles.startupOverlay, { opacity: splashOpacity }]}>
          <StatusBar barStyle="light-content" backgroundColor="#0B1932" />
          <Image
            source={require('./assets/images/smarttrash-logo-transparent.png')}
            resizeMode="contain"
            style={styles.startupLogo}
          />
          <Text style={styles.startupTitle}>SmartTrashApp</Text>
          <Text style={styles.startupSubtitle}>Monitoring sampah lebih mudah</Text>
          <View style={styles.startupLoadingTrack}>
            <Animated.View
              style={[
                styles.startupLoadingLine,
                {
                  transform: [
                    {
                      translateX: splashLoadingProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-30, 130],
                      }),
                    },
                    { rotate: '-25deg' },
                  ],
                },
              ]}
            />
          </View>
          <Text style={styles.startupLoadingText}>Memuat...</Text>
        </Animated.View>
      )}
    </View>
  );
}

// Fungsi Helper Minta Izin Notifikasi
async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Reminder Tong Sampah',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }
  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      Alert.alert('Izin Ditolak', 'Aktifkan izin notifikasi agar reminder petugas dapat muncul.');
    }
  }
}

// ============================================================================
// STYLING (Mengikuti Palet Biru Gelap, Putih Bersih, & Aksen Kuning/Hijau)
// ============================================================================
const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
    backgroundColor: '#0B1932',
  },
  dashboardLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  dashboardScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#071126',
  },
  subScreenLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    elevation: 16,
    backgroundColor: '#F4F7FC',
    overflow: 'hidden',
  },
  bottomNavigationLayer: {
    position: 'absolute',
    right: 0,
    bottom: 20,
    left: 0,
    zIndex: 5,
    elevation: 24,
    alignItems: 'center',
  },
  bottomNavigation: {
    width: '84%',
    maxWidth: 350,
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 28,
    backgroundColor: '#0A1D6E',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    elevation: 12,
    shadowColor: '#071126',
    shadowOpacity: 0.24,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  bottomNavigationItem: {
    flex: 1,
    height: 54,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomNavigationIndicator: {
    position: 'absolute',
    top: '50%',
    left: 0,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#13B68A',
  },
  bottomNavigationIconWrap: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  bottomNavigationCenterIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  bottomNavigationLabel: {
    color: '#AAB7D0',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  bottomNavigationLabelActive: {
    color: '#FFFFFF',
  },
  startupOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: '#0B1932',
    justifyContent: 'center',
    alignItems: 'center',
  },
  startupLogo: {
    width: 174,
    height: 262,
  },
  startupTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: 'bold',
    marginTop: 10,
  },
  startupSubtitle: {
    color: '#B8C6FF',
    fontSize: 13,
    marginTop: 6,
  },
  startupLoadingTrack: {
    width: 128,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    overflow: 'hidden',
    marginTop: 24,
  },
  startupLoadingLine: {
    width: 28,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#13B68A',
  },
  startupLoadingText: {
    color: '#B8C6FF',
    fontSize: 11,
    marginTop: 8,
  },
  authRoot: {
    flex: 1,
    backgroundColor: '#F4F7FC',
  },
  authSafeArea: {
    flex: 1,
  },
  authScrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: 22,
    paddingTop: 0,
    paddingBottom: 24,
  },
  authSignupHero: {
    alignItems: 'center',
    marginHorizontal: -22,
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 104,
    backgroundColor: '#0A1D6E',
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },
  authLoginHero: {
    paddingBottom: 96,
  },
  authSignupLogo: {
    width: 58,
    height: 58,
    marginBottom: 10,
  },
  authLoginLogo: {
    width: 72,
    height: 72,
    marginBottom: 10,
  },
  authSignupTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    lineHeight: 30,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  authSignupSubtitle: {
    color: '#DDE5FF',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 6,
  },
  authCard: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    elevation: 4,
    shadowColor: '#0A1D6E',
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  authSignupCard: {
    marginTop: -78,
    padding: 20,
  },
  authLoginCard: {
    marginTop: -70,
  },
  authSignupFormTitle: {
    color: '#0A1D6E',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  authLabel: {
    color: '#1A2138',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 7,
  },
  authInput: {
    height: 48,
    borderWidth: 1,
    borderColor: '#DCE3EF',
    borderRadius: 12,
    paddingHorizontal: 14,
    color: '#1A2138',
    backgroundColor: '#FFFFFF',
    marginBottom: 16,
  },
  authShiftSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    marginBottom: 0,
  },
  authShiftSelectorOpen: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  authShiftPicker: {
    position: 'relative',
    zIndex: 1,
    marginBottom: 16,
  },
  authShiftPickerOpen: {
    zIndex: 20,
    elevation: 20,
  },
  authShiftValue: {
    flex: 1,
    color: '#1A2138',
    fontSize: 14,
    marginRight: 10,
  },
  authShiftOptions: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    zIndex: 21,
    elevation: 21,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: '#DCE3EF',
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    backgroundColor: '#FFFFFF',
    padding: 8,
  },
  authShiftOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#DCE3EF',
    borderRadius: 12,
    paddingHorizontal: 14,
    marginTop: 8,
  },
  authShiftOptionSelected: {
    borderColor: '#0A1D6E',
    backgroundColor: '#EEF2FF',
  },
  authShiftOptionText: {
    flex: 1,
    color: '#1A2138',
    fontSize: 13,
    marginRight: 10,
  },
  authTerms: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: -3,
    marginBottom: 14,
  },
  authCheckbox: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderColor: '#9AA8C3',
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 9,
    marginTop: 1,
  },
  authCheckboxSelected: {
    borderColor: '#0A1D6E',
    backgroundColor: '#0A1D6E',
  },
  authTermsText: {
    flex: 1,
    color: '#6E7A94',
    fontSize: 12,
    lineHeight: 18,
  },
  authError: {
    color: '#C62828',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
    marginBottom: 12,
  },
  authNotice: {
    color: '#256B43',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
    marginBottom: 12,
  },
  authButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#0A1D6E',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  authButtonDisabled: {
    opacity: 0.65,
  },
  authButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  authModeButton: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  authModeText: {
    color: '#0A1D6E',
    fontSize: 13,
    fontWeight: '600',
  },
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: '#F4F7FC',
  },
  blueHeader: {
    backgroundColor: '#0A1D6E',
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 34,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  menuButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerLogoBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    position: 'relative',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerLogo: {
    width: 28,
    height: 28,
  },
  headerTitle: { fontSize: 26, fontWeight: 'bold', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 13, color: '#B8C6FF', marginTop: 4 },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    padding: 18,
    paddingBottom: 112,
  },
  sensorCarouselSection: {
    width: '100%',
    marginBottom: 8,
  },
  sensorSelectorHeader: {
    marginBottom: 10,
  },
  sensorSelectorTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  sensorSelectorPills: {
    alignItems: 'center',
    paddingRight: 8,
  },
  sensorSelectorPill: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 14,
    marginRight: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  sensorSelectorPillActive: {
    backgroundColor: '#13B68A',
    borderColor: '#13B68A',
  },
  sensorSelectorPillText: {
    color: '#E2E9FF',
    fontSize: 12,
    fontWeight: '600',
  },
  sensorSelectorPillTextActive: {
    color: '#FFFFFF',
  },
  sensorCarousel: {
    width: '100%',
    flexGrow: 0,
  },
  sensorCarouselPagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -8,
    marginBottom: 16,
  },
  sensorCarouselDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#B8C6FF',
    marginHorizontal: 3,
  },
  sensorCarouselDotActive: {
    width: 18,
    backgroundColor: '#13B68A',
  },
  sensorCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    elevation: 3,
    shadowColor: '#0A1D6E',
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  sensorCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sensorCardTitleGroup: {
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  sensorCardTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#0A1D6E',
  },
  sensorCardSubtitle: {
    color: '#6E7A94',
    fontSize: 11,
    marginTop: 3,
  },
  sensorStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  sensorStatusLive: { backgroundColor: '#E8F5E9' },
  sensorStatusDemo: { backgroundColor: '#E8EEF7' },
  sensorStatusError: { backgroundColor: '#FDECEA' },
  sensorStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#43A047',
    marginRight: 5,
  },
  sensorStatusDotError: { backgroundColor: '#D32F2F' },
  sensorStatusText: {
    color: '#0A1D6E',
    fontSize: 10,
    fontWeight: 'bold',
  },
  sensorPreviewBody: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dashboardMetricBody: {
    minHeight: 76,
    paddingHorizontal: 8,
  },
  dashboardMetricIcon: {
    width: 58,
    height: 58,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  petugasProfileBody: {
    alignItems: 'flex-start',
  },
  petugasProfileIcon: {
    backgroundColor: '#FFF8E1',
  },
  petugasProfileImage: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  petugasProfileInfo: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  petugasProfileOpenButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  petugasProfileOpenText: {
    flex: 1,
    minWidth: 0,
  },
  petugasProfileName: {
    color: '#0A1D6E',
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 'bold',
  },
  petugasProfileDetail: {
    color: '#6E7A94',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 2,
  },
  petugasProfileMessage: {
    color: '#6E7A94',
    fontSize: 13,
    lineHeight: 19,
  },
  petugasProfileError: {
    color: '#C62828',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 4,
  },
  profilePageContent: {
    padding: 16,
    paddingBottom: 112,
  },
  profilePageCard: {
    position: 'relative',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    paddingTop: 54,
    elevation: 3,
    shadowColor: '#0A1D6E',
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  profilePageEditButton: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0A1D6E',
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  profilePageEditButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 5,
  },
  profilePageHero: {
    flexDirection: 'column',
    alignItems: 'center',
  },
  profilePageAvatar: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: '#FFF8E1',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    overflow: 'hidden',
  },
  profilePageAvatarImage: {
    width: '100%',
    height: '100%',
  },
  profilePageIdentity: {
    alignItems: 'center',
  },
  profilePageName: {
    color: '#0A1D6E',
    fontSize: 23,
    lineHeight: 29,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  profilePageRole: {
    color: '#6E7A94',
    fontSize: 14,
    marginTop: 3,
    textAlign: 'center',
  },
  profilePageDetails: {
    marginTop: 18,
    borderTopWidth: 1,
    borderTopColor: '#E8EEF7',
  },
  profilePageDetailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E8EEF7',
  },
  profilePageDetailLabel: {
    width: '38%',
    color: '#6E7A94',
    fontSize: 13,
    lineHeight: 19,
  },
  profilePageDetailValue: {
    flex: 1,
    color: '#1A2138',
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
  },
  profileEditOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: 'rgba(6, 20, 60, 0.48)',
  },
  profileEditBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  profileEditCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    elevation: 8,
  },
  profileEditContent: {
    padding: 20,
  },
  profileEditTitle: {
    color: '#0A1D6E',
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 18,
  },
  profileEditPhotoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  profileEditAvatar: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: '#FFF8E1',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  profileEditAvatarImage: {
    width: '100%',
    height: '100%',
  },
  profileEditPhotoActions: {
    flex: 1,
    marginLeft: 14,
  },
  profileEditPhotoLabel: {
    color: '#1A2138',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  profileEditPhotoButton: {
    alignSelf: 'flex-start',
    minWidth: 96,
    minHeight: 34,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#0A1D6E',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  profileEditPhotoButtonText: {
    color: '#0A1D6E',
    fontSize: 12,
    fontWeight: '600',
  },
  profileEditPhotoHint: {
    color: '#6E7A94',
    fontSize: 10,
    marginTop: 5,
  },
  profileEditShiftOption: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#DCE3EF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  profileEditShiftSelected: {
    backgroundColor: '#F2F5FF',
    borderColor: '#0A1D6E',
  },
  profileEditShiftText: {
    flex: 1,
    color: '#1A2138',
    fontSize: 12,
    lineHeight: 17,
    marginRight: 8,
  },
  profileEditActions: {
    flexDirection: 'row',
    marginTop: 8,
  },
  profileEditCancelButton: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#DCE3EF',
    borderRadius: 12,
    marginRight: 10,
  },
  profileEditCancelText: {
    color: '#0A1D6E',
    fontSize: 14,
    fontWeight: '600',
  },
  profileEditSaveButton: {
    flex: 1,
    marginTop: 0,
  },
  dashboardMetricDot: {
    backgroundColor: '#7182A8',
  },
  batteryLiveDot: {
    backgroundColor: '#22C55E',
  },
  sensorVisual: {
    width: 120,
    height: 160,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  sensorLid: {
    width: 112,
    height: 12,
    borderRadius: 5,
    backgroundColor: '#0A1D6E',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
    zIndex: 1,
  },
  sensorLidHandle: {
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  sensorCan: {
    width: 96,
    height: 140,
    borderWidth: 2,
    borderTopWidth: 0,
    borderColor: '#0A1D6E',
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
    overflow: 'hidden',
  },
  sensorLiquidArea: {
    position: 'absolute',
    left: 3,
    right: 3,
    bottom: 3,
    height: 124,
    overflow: 'hidden',
    borderBottomLeftRadius: 17,
    borderBottomRightRadius: 17,
  },
  sensorFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    borderBottomLeftRadius: 17,
    borderBottomRightRadius: 17,
  },
  sensorWave: {
    position: 'absolute',
    top: -8,
    left: -28,
    width: 140,
    height: 19,
    borderRadius: 70,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  sensorWaveSecondary: {
    position: 'absolute',
    top: -5,
    left: -18,
    width: 130,
    height: 15,
    borderRadius: 65,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  sensorCanRibLeft: {
    position: 'absolute',
    top: 10,
    bottom: 9,
    left: 16,
    width: 2,
    backgroundColor: 'rgba(10, 29, 110, 0.12)',
  },
  sensorCanRibRight: {
    position: 'absolute',
    top: 10,
    bottom: 9,
    right: 16,
    width: 2,
    backgroundColor: 'rgba(10, 29, 110, 0.12)',
  },
  sensorControls: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  sensorSizeValue: {
    color: '#0A1D6E',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 'bold',
  },
  sensorLocation: {
    color: '#1A2138',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
    marginTop: 2,
  },
  sensorSizeLabel: {
    color: '#6E7A94',
    fontSize: 10,
    marginTop: 3,
  },
  sensorModeHint: {
    color: '#8A94A6',
    fontSize: 9,
    marginTop: 6,
  },
  sensorModeHintWarning: {
    color: '#0A1D6E',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },

  // Layar Daftar Reminder
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E8EEF7',
  },
  listHeaderTitle: {
    flexShrink: 1,
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0A1D6E',
  },
  listHeaderLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  bellWrapper: {
    position: 'relative',
    marginLeft: 8,
  },
  listScroll: { padding: 12, paddingBottom: 112 },
  emptyState: {
    minHeight: 220,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
  },
  emptyStateTitle: {
    color: '#1A2138',
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 12,
  },
  emptyStateMessage: {
    color: '#6E7A94',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 6,
  },
  retryButton: {
    backgroundColor: '#0A1D6E',
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 18,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  addBinButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0A1D6E',
    borderRadius: 12,
    marginBottom: 14,
    paddingHorizontal: 14,
  },
  addBinButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 8,
  },
  wifiSetupListButton: {
    marginTop: -4,
  },
  wifiSetupScreen: {
    flex: 1,
    backgroundColor: '#F3F6FC',
  },
  wifiSetupHeader: {
    minHeight: 82,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: '#0A1D6E',
  },
  wifiSetupHeaderText: {
    flex: 1,
  },
  wifiSetupTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '700',
  },
  wifiSetupSubtitle: {
    color: '#C8D4FF',
    fontSize: 12,
    marginTop: 4,
  },
  wifiSetupCloseButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  wifiConnectionSummary: {
    padding: 12,
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    elevation: 2,
  },
  wifiConnectionSummaryHeading: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  wifiConnectionSummaryTitle: {
    marginLeft: 7,
    color: '#0A1D6E',
    fontSize: 13,
    fontWeight: '700',
  },
  wifiConnectionSummaryStatus: {
    marginTop: 6,
    color: '#52617D',
    fontSize: 12,
    fontWeight: '600',
  },
  wifiConnectionSummaryStatusVerified: {
    color: '#157347',
  },
  wifiConnectionSummaryStatusWaiting: {
    color: '#A26000',
  },
  wifiConnectionSummaryLastUpdate: {
    marginTop: 4,
    color: '#6E7A94',
    fontSize: 11,
  },
  wifiSetupContent: {
    flex: 1,
  },
  wifiSetupScroll: {
    padding: 16,
    paddingBottom: 20,
  },
  wifiDeviceButton: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#DCE3F0',
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
  },
  wifiDeviceIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#E8EEFF',
  },
  wifiDeviceDetails: {
    flex: 1,
    marginLeft: 11,
  },
  wifiDeviceName: {
    color: '#0A1D6E',
    fontSize: 14,
    fontWeight: '700',
  },
  wifiDeviceLocation: {
    marginTop: 3,
    color: '#6E7A94',
    fontSize: 11,
  },
  wifiSetupCard: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    elevation: 2,
    shadowColor: '#0A1D6E',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  wifiSetupCardTitle: {
    marginBottom: 8,
    color: '#0A1D6E',
    fontSize: 15,
    fontWeight: '700',
  },
  wifiMenuAdminCard: {
    padding: 14,
    marginBottom: 10,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE3F0',
  },
  wifiFormInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#DCE3F0',
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    color: '#17233E',
    fontSize: 13,
  },
  wifiPasswordRow: {
    position: 'relative',
    marginTop: 10,
  },
  wifiPasswordInput: {
    paddingRight: 48,
  },
  wifiPasswordToggle: {
    position: 'absolute',
    right: 4,
    top: 4,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wifiNetworkButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#DCE3F0',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  wifiNetworkButtonSelected: {
    borderColor: '#0A1D6E',
    backgroundColor: '#EEF2FF',
  },
  wifiNetworkName: {
    flex: 1,
    marginLeft: 8,
    color: '#17233E',
    fontSize: 13,
    fontWeight: '700',
  },
  wifiNetworkRssi: {
    color: '#6E7A94',
    fontSize: 11,
  },
  wifiSetupEmphasis: {
    color: '#0A1D6E',
    fontWeight: '700',
  },
  wifiSetupInfo: {
    marginTop: 10,
    marginBottom: 8,
    color: '#52617D',
    fontSize: 12,
    lineHeight: 18,
  },
  wifiMenuButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#DCE3F0',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  wifiMenuButtonText: {
    flex: 1,
    marginLeft: 10,
    color: '#0A1D6E',
    fontSize: 13,
    fontWeight: '700',
  },
  wifiPrimaryButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginTop: 8,
    borderRadius: 11,
    backgroundColor: '#0A1D6E',
  },
  wifiPrimaryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  wifiSetupError: {
    color: '#B42318',
    fontSize: 12,
    lineHeight: 17,
    marginVertical: 6,
  },
  wifiBackButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 5,
  },
  wifiBackButtonText: {
    color: '#0A1D6E',
    fontSize: 12,
    fontWeight: '700',
  },
  wifiMonitoringButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 14,
    marginBottom: 10,
    borderRadius: 11,
    backgroundColor: '#0A1D6E',
  },
  wifiMonitoringButtonText: {
    marginLeft: 8,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  binCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    elevation: 2,
  },
  binCardLeft: { flexDirection: 'row', flex: 1, minWidth: 0, alignItems: 'center' },
  trashAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    flexShrink: 0,
  },
  binInfo: { flex: 1, minWidth: 0, paddingRight: 6 },
  binLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  binLocation: { fontSize: 14, fontWeight: 'bold', color: '#1A2138', flexShrink: 1 },
  binDeleteButton: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FDECEA',
    borderRadius: 9,
    marginLeft: 5,
    flexShrink: 0,
  },
  binEditButton: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8EEF7',
    borderRadius: 9,
    marginLeft: 5,
    flexShrink: 0,
  },
  binStaff: { fontSize: 12, color: '#4A5568', marginTop: 2 },
  binTime: { fontSize: 11, color: '#8A94A6', marginTop: 1 },
  progressTrack: {
    height: 6,
    backgroundColor: '#EDF2F7',
    borderRadius: 3,
    marginTop: 8,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 3 },
  binCardRight: {
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    minWidth: 44,
    marginLeft: 4,
  },
  percentBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  percentText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 12 },
  emptyBtn: {
    backgroundColor: '#0A1D6E',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    marginTop: 8,
  },
  emptyBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: 'bold' },
  confirmOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  confirmBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(10, 29, 110, 0.45)',
  },
  confirmDialog: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    elevation: 8,
  },
  confirmIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#E8EEF7',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  confirmTitle: {
    color: '#0A1D6E',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  binFormInput: {
    width: '100%',
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#D9E1EF',
    borderRadius: 10,
    paddingHorizontal: 12,
    color: '#1A2138',
    backgroundColor: '#FFFFFF',
    marginTop: 16,
  },
  deleteBinConfirmIcon: {
    backgroundColor: '#FDECEA',
  },
  confirmMessage: {
    color: '#4A5568',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
  },
  confirmError: {
    color: '#C62828',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
  },
  confirmActions: {
    flexDirection: 'row',
    width: '100%',
    marginTop: 20,
  },
  confirmCancelButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#F2F5FA',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  confirmCancelText: {
    color: '#0A1D6E',
    fontSize: 14,
    fontWeight: '600',
  },
  confirmSubmitButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#0A1D6E',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  deleteBinConfirmButton: {
    backgroundColor: '#C43F3F',
  },
  confirmSubmitDisabled: {
    opacity: 0.65,
  },
  confirmSubmitText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },

  sidebarOverlay: {
    flex: 1,
    justifyContent: 'center',
  },
  sidebarBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(7, 18, 54, 0.64)',
  },
  sidebar: {
    position: 'absolute',
    left: 0,
    top: Platform.OS === 'android' ? 30 : 48,
    bottom: 12,
    width: '90%',
    maxWidth: 380,
    backgroundColor: '#F6F8FD',
    borderRadius: 24,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#071236',
    shadowOpacity: 0.22,
    shadowRadius: 18,
  },
  sidebarHeader: {
    backgroundColor: '#0A1D6E',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
  },
  sidebarBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sidebarBrandIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarBrandImage: {
    width: 26,
    height: 26,
  },
  sidebarBrandName: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
    marginLeft: 10,
  },
  sidebarTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: 'bold',
  },
  sidebarProfile: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
  },
  sidebarAvatar: {
    width: 54,
    height: 54,
    borderRadius: 17,
    backgroundColor: '#FFF8E1',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  sidebarAvatarImage: {
    width: '100%',
    height: '100%',
  },
  sidebarIdentity: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
  },
  sidebarEyebrow: {
    color: '#B8C6FF',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  sidebarAccount: {
    color: '#D9E1FF',
    fontSize: 11,
    marginTop: 3,
  },
  sidebarDutyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 14,
  },
  sidebarDutyDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#83E3A4',
    marginRight: 7,
  },
  sidebarDutyText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  sidebarCloseButton: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarMenuScroll: {
    flex: 1,
  },
  sidebarMenuContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 14,
  },
  sidebarSectionTitle: {
    color: '#8691A8',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 12,
    marginLeft: 3,
  },
  sidebarMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#E7ECF5',
    marginBottom: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  sidebarMenuItemActive: {
    backgroundColor: '#0A1D6E',
    borderColor: '#0A1D6E',
  },
  sidebarIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarIconBoxActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  sidebarProfileIconBox: {
    backgroundColor: '#EEF2FF',
  },
  sidebarReminderIconBox: {
    backgroundColor: '#FFF0EE',
  },
  wifiSetupIconBox: {
    backgroundColor: '#EAF0FF',
  },
  sidebarMenuText: {
    flex: 1,
    minWidth: 0,
    marginLeft: 11,
  },
  sidebarMenuTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1A2138',
  },
  sidebarMenuTitleActive: {
    color: '#FFFFFF',
  },
  sidebarMenuSubtitle: {
    fontSize: 12,
    color: '#7A859B',
    marginTop: 3,
  },
  sidebarMenuSubtitleActive: {
    color: '#CBD5FF',
  },
  sidebarFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 18,
    borderTopWidth: 1,
    borderTopColor: '#E3E9F3',
    backgroundColor: '#F6F8FD',
  },
  sidebarLogoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#F1DADA',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  sidebarLogoutIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#FFF0EE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarLogoutTitle: {
    color: '#C43F3F',
    fontSize: 13,
    fontWeight: '700',
  },
  sidebarLogoutSubtitle: {
    color: '#9B7676',
    fontSize: 11,
    marginTop: 3,
  },

});