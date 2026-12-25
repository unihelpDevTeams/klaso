import Ionicons from '@expo/vector-icons/Ionicons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from '../context/ThemeContext'
import { verifyPayment } from '../services/paymentService'

const normalizeStatus = (value) => String(value || 'pending').toLowerCase().replace(/\s+/g, '_')

export default function PaymentValidationScreen() {
  const router = useRouter()
  const params = useLocalSearchParams()
  const { colors, isDark } = useTheme()
  const reference = useMemo(() => String(params.reference || params.tx_ref || params.txRef || ''), [params])
  const [status, setStatus] = useState(normalizeStatus(params.status))
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')

  const validate = useCallback(async () => {
    if (!reference) {
      setMessage('This payment has no transaction reference. Please contact support so we can trace it.')
      return
    }
    setChecking(true)
    setMessage('')
    try {
      const result = await verifyPayment(reference)
      const confirmed = Boolean(result.verified || result.ok || String(result.status).toLowerCase() === 'success')
      setStatus(confirmed ? 'successful' : normalizeStatus(result.status || 'pending'))
      setMessage(confirmed
        ? 'Your payment is confirmed. Your learning access is safe.'
        : 'The payment provider has not confirmed this transaction yet. Do not pay again; try again later.')
    } catch (error) {
      setMessage(error.message || 'We could not check this payment right now. Please try again.')
    } finally {
      setChecking(false)
    }
  }, [reference])

  useEffect(() => {
    const timer = setTimeout(validate, 0)
    return () => clearTimeout(timer)
  }, [validate])

  const successful = ['success', 'successful', 'completed', 'paid', 'verified'].includes(status)
  const failed = ['failed', 'cancelled', 'canceled', 'abandoned'].includes(status)
  const debited = String(params.debited).toLowerCase() === 'true' || status.includes('debit') || status.includes('charged')
  const accent = successful ? '#16A34A' : failed ? '#DC2626' : '#D97706'
  const title = successful ? 'Payment confirmed' : failed ? 'Payment was not completed' : debited ? 'Debited — confirmation pending' : 'Payment is being confirmed'
  const icon = successful ? 'checkmark-circle' : failed ? 'close-circle' : 'time'

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={22} color={colors.text} /></Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Payment status</Text><View style={styles.back} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.statusCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.iconCircle, { backgroundColor: `${accent}20` }]}><Ionicons name={icon} size={42} color={accent} /></View>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            {successful ? 'You can continue learning.' : failed ? 'No money should be taken for a failed payment. If you were debited, keep this reference for support.' : debited ? 'Your account was debited, but the payment provider has not confirmed access yet.' : 'The payment provider is still checking this transaction. If your bank has debited you, this status will update after confirmation.'}
          </Text>
        </View>
        <View style={[styles.info, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name={debited ? 'alert-circle-outline' : 'shield-checkmark-outline'} size={21} color={debited ? accent : colors.primary} />
          <Text style={[styles.infoText, { color: colors.textMuted }]}>{debited ? 'Your money is not being ignored. Keep this reference and do not pay again. We will unlock access or investigate the transaction after confirmation.' : 'Do not start a second payment while this one is pending. We will only unlock access after the provider confirms it.'}</Text>
        </View>
        <View style={[styles.details, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.detailLabel, { color: colors.textMuted }]}>Transaction reference</Text>
          <Text style={[styles.reference, { color: colors.text }]} selectable>{reference || 'Unavailable'}</Text>
          {params.title ? <><Text style={[styles.detailLabel, { color: colors.textMuted }]}>Item</Text><Text style={[styles.detailValue, { color: colors.text }]}>{params.title}</Text></> : null}
        </View>
        {message ? <Text style={[styles.message, { color: colors.textMuted }]}>{message}</Text> : null}
        {!successful && !failed ? <Pressable disabled={checking} onPress={validate} style={[styles.primary, { backgroundColor: checking ? colors.textMuted : colors.primary }]}>{checking ? <ActivityIndicator color="#fff" /> : <><Ionicons name="refresh" size={18} color="#fff" /><Text style={styles.primaryText}>Validate payment again</Text></>}</Pressable> : null}
        {successful ? <Pressable onPress={() => router.replace({ pathname: '/screens/lesson', params: { courseId: params.courseId, title: params.title } })} style={[styles.primary, { backgroundColor: colors.primary }]}><Text style={styles.primaryText}>Continue learning</Text></Pressable> : null}
        <Pressable onPress={() => router.back()} style={styles.secondary}><Text style={[styles.secondaryText, { color: colors.textMuted }]}>{failed ? 'Choose another payment method' : 'Close'}</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({ safe: { flex: 1 }, header: { height: 56, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }, back: { width: 40, height: 40, justifyContent: 'center' }, headerTitle: { fontSize: 17, fontWeight: '800' }, content: { padding: 16, gap: 14 }, statusCard: { borderWidth: 1, borderRadius: 18, alignItems: 'center', padding: 26 }, iconCircle: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }, title: { fontSize: 21, fontWeight: '800', textAlign: 'center' }, subtitle: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8 }, info: { borderWidth: 1, borderRadius: 14, padding: 15, flexDirection: 'row', gap: 10 }, infoText: { flex: 1, fontSize: 13, lineHeight: 19 }, details: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 6 }, detailLabel: { fontSize: 12, marginTop: 4 }, reference: { fontSize: 13, fontWeight: '700' }, detailValue: { fontSize: 15, fontWeight: '700' }, message: { fontSize: 13, lineHeight: 19, textAlign: 'center' }, primary: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, primaryText: { color: '#fff', fontSize: 14, fontWeight: '800' }, secondary: { alignItems: 'center', padding: 12 }, secondaryText: { fontSize: 14, fontWeight: '700' }, })
