import Ionicons from '@expo/vector-icons/Ionicons'
import * as WebBrowser from 'expo-web-browser'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore'
import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { auth, db } from '../firebase/config'
import { useTheme } from '../context/ThemeContext'
import { useAppDialog } from '../context/AppDialogContext'
import { checkTutorialPurchase, initializePayment } from '../services/paymentService'

function formatDate(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function numericValue(value) {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim()
      ? Number(value)
      : NaN
  return Number.isFinite(parsed) ? parsed : null
}

export default function CourseDetailsScreen() {
  const router = useRouter()
  const showAlert = useAppDialog()
  const params = useLocalSearchParams()
  const { colors, isDark } = useTheme()

  const courseId = params.id ? String(params.id) : ''
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [activeTab, setActiveTab] = useState('overview')
  const [isBookmarked, setIsBookmarked] = useState(false)
  const [savingBookmark, setSavingBookmark] = useState(false)
  const [purchaseStatus, setPurchaseStatus] = useState({ checking: true, purchased: false, hasAccess: false })
  const [processingPayment, setProcessingPayment] = useState(false)

  useEffect(() => {
    let active = true

    async function fetchCourseDetails() {
      setLoading(true)
      setLoadError('')
      try {
        if (!courseId) {
          setCourse(null)
          setLoadError('No course was selected.')
          return
        }

        const docRef = doc(db, 'courses', courseId)
        const docSnap = await getDoc(docRef)

        if (!docSnap.exists()) {
          setCourse(null)
          setLoadError('This course could not be found or is no longer available.')
          return
        }

        const data = docSnap.data()
        let curriculum = Array.isArray(data.curriculum) ? data.curriculum : []
        let primaryLesson = null

        if (data.lessonId) {
          const lessonSnapshot = await getDoc(doc(db, 'lessons', data.lessonId))
          if (lessonSnapshot.exists()) {
            const lesson = lessonSnapshot.data()
            primaryLesson = lesson
            if (curriculum.length === 0) {
              curriculum = [{
                id: lessonSnapshot.id,
                title: lesson.title,
                description: lesson.description,
                duration: lesson.duration,
                isFree: lesson.isFree === true,
                videoUrl: lesson.videoUrl,
              }]
            }
          }
        } else if (curriculum.length === 0) {
          const lessonSnapshot = await getDocs(
            query(collection(db, 'lessons'), where('courseId', '==', courseId))
          )
          primaryLesson = lessonSnapshot.docs[0]?.data() || null
          curriculum = lessonSnapshot.docs.map((lessonDoc) => {
            const lesson = lessonDoc.data()
            return {
              id: lessonDoc.id,
              title: lesson.title,
              description: lesson.description,
              duration: lesson.duration,
              isFree: lesson.isFree === true,
              videoUrl: lesson.videoUrl,
            }
          })
        }

        const embeddedTutor =
          typeof data.tutor === 'string'
            ? { name: data.tutor }
            : data.tutor && typeof data.tutor === 'object'
              ? data.tutor
              : {}
        const tutorId = data.createdBy || embeddedTutor.uid || embeddedTutor.id || ''
        let tutorProfile = null
        if (tutorId) {
          try {
            const tutorSnapshot = await getDoc(doc(db, 'tutorProfiles', tutorId))
            if (tutorSnapshot.exists() && tutorSnapshot.data().approved === true) {
              tutorProfile = tutorSnapshot.data()
            }
          } catch (profileError) {
            console.error('Unable to load public tutor profile:', profileError)
          }
        }

        if (!active) return

        if (auth.currentUser) {
          try {
            const purchaseResult = await checkTutorialPurchase(courseId)
            if (active) {
              setPurchaseStatus({
                checking: false,
                purchased: Boolean(purchaseResult.purchased || purchaseResult.hasAccess),
                hasAccess: Boolean(purchaseResult.hasAccess || purchaseResult.purchased),
              })
            }
          } catch (error) {
            console.error('Unable to check purchase status:', error)
            if (active) {
              setPurchaseStatus({ checking: false, purchased: false, hasAccess: false })
            }
          }
        } else if (active) {
          setPurchaseStatus({ checking: false, purchased: false, hasAccess: false })
        }

        const tutor = {
          ...embeddedTutor,
          uid: tutorId,
          name: tutorProfile?.name || embeddedTutor.name || (tutorId ? 'Tutor' : ''),
          avatar: tutorProfile?.photoURL || embeddedTutor.avatar || '',
          bio: tutorProfile?.bio || embeddedTutor.bio || '',
          subject: tutorProfile?.subject || embeddedTutor.subject || '',
          education: tutorProfile?.education || embeddedTutor.education || '',
          experience: tutorProfile?.experience || embeddedTutor.experience || '',
          hourlyRate: tutorProfile?.hourlyRate ?? embeddedTutor.hourlyRate ?? null,
          rating: tutorProfile?.rating ?? embeddedTutor.rating ?? null,
          reviewsCount: tutorProfile?.reviewsCount ?? embeddedTutor.reviewsCount ?? null,
          verified: tutorProfile?.approved === true || embeddedTutor.verified === true,
        }
        const parsedPrice =
          typeof data.price === 'number'
            ? data.price
            : typeof data.price === 'string' && data.price.trim()
              ? Number(data.price)
              : NaN
        const price = Number.isFinite(parsedPrice) ? parsedPrice : null
        const parsedOriginalPrice =
          typeof data.originalPrice === 'number'
            ? data.originalPrice
            : typeof data.originalPrice === 'string' && data.originalPrice.trim()
              ? Number(data.originalPrice)
              : NaN

        setCourse({
          id: docSnap.id,
          title: data.title || params.title || '',
          headline: data.headline || data.description || primaryLesson?.description || '',
          subject: data.subject || '',
          level: data.level || '',
          rating: numericValue(data.rating),
          reviewsCount: numericValue(data.reviewsCount),
          studentsCount: numericValue(data.studentsCount),
          duration: data.duration || '',
          publishedAt: data.createdAt || null,
          videoUrl: data.videoUrl || '',
          lessonsCount: typeof data.lessonsCount === 'number' ? data.lessonsCount : curriculum.length,
          price,
          originalPrice: Number.isFinite(parsedOriginalPrice) ? parsedOriginalPrice : null,
          image: data.thumbnailUrl || data.image || '',
          tutor,
          hashtags: Array.isArray(data.hashtags)
            ? data.hashtags.filter((tag) => typeof tag === 'string' && tag.trim())
            : Array.isArray(primaryLesson?.hashtags)
              ? primaryLesson.hashtags.filter((tag) => typeof tag === 'string' && tag.trim())
              : [],
          learningPoints: Array.isArray(data.learningPoints)
            ? data.learningPoints.filter((point) => typeof point === 'string' && point.trim())
            : [],
          curriculum,
        })
      } catch (error) {
        console.error('Error fetching course details:', error)
        if (active) {
          setCourse(null)
          setLoadError('Unable to load this course right now. Please try again.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    // Check if course is already bookmarked
    async function checkBookmark() {
      if (!auth.currentUser) return
      try {
        const q = query(
          collection(db, 'saved_courses'),
          where('userId', '==', auth.currentUser.uid),
          where('courseId', '==', courseId)
        )
        const snap = await getDocs(q)
        setIsBookmarked(!snap.empty)
      } catch {
        // Ignore
      }
    }

    fetchCourseDetails()
    checkBookmark()

    return () => {
      active = false
    }
  }, [courseId, params.title])

  const handleShare = async () => {
    if (!course) return
    try {
      await Share.share({
        message: `Check out "${course.title}" on Klaso Online Academy! Master ${course.subject} with top tutors.`,
      })
    } catch {
      // dismissed
    }
  }

  const handleBookmark = async () => {
    if (!auth.currentUser) {
      showAlert('Sign in to save this tutorial', 'Sign in to add this tutorial to your saved list.')
      return
    }

    if (savingBookmark) return
    setSavingBookmark(true)

    try {
      const q = query(
        collection(db, 'saved_courses'),
        where('userId', '==', auth.currentUser.uid),
        where('courseId', '==', courseId)
      )
      const snap = await getDocs(q)

      if (!snap.empty) {
        // Delete bookmark
        const deletes = snap.docs.map((d) => deleteDoc(doc(db, 'saved_courses', d.id)))
        await Promise.all(deletes)
        setIsBookmarked(false)
        showAlert('Removed from saved tutorials', 'This tutorial has been removed from your saved list.')
      } else {
        // Add bookmark
        await addDoc(collection(db, 'saved_courses'), {
          userId: auth.currentUser.uid,
          courseId,
          title: course.title,
          subject: course.subject,
          price: course.price,
          rating: course.rating,
          tutor: course.tutor?.name || course.tutor,
          image: course.image || course.thumbnailUrl,
          createdAt: serverTimestamp(),
        })
        setIsBookmarked(true)
        showAlert('Tutorial saved', 'You can find this tutorial in My Learning.')
      }
    } catch (error) {
      console.error('Unable to update saved tutorial:', error)
      setIsBookmarked(!isBookmarked)
      showAlert('Couldn’t update saved tutorials', 'Please try again in a moment.')
    } finally {
      setSavingBookmark(false)
    }
  }

  const refreshPurchaseState = async () => {
    if (!courseId || !auth.currentUser) {
      setPurchaseStatus({ checking: false, purchased: false, hasAccess: false })
      return
    }

    try {
      const result = await checkTutorialPurchase(courseId)
      setPurchaseStatus({ checking: false, purchased: Boolean(result.purchased || result.hasAccess), hasAccess: Boolean(result.hasAccess || result.purchased) })
    } catch (error) {
      setPurchaseStatus({ checking: false, purchased: false, hasAccess: false })
      console.error('Unable to refresh purchase state:', error)
    }
  }

  const handleEnroll = async () => {
    if (!course) return

    if (course.price === 0 || purchaseStatus.purchased) {
      router.push({
        pathname: '/screens/lesson',
        params: { courseId: course.id, title: course.title, videoUrl: course.videoUrl },
      })
      return
    }

    if (!auth.currentUser) {
      showAlert('Sign in to continue', 'Sign in to purchase this tutorial.')
      return
    }

    if (typeof course.price !== 'number' || course.price < 0) {
      showAlert('Price not available', 'The tutor hasn’t set a price for this tutorial yet.')
      return
    }

    if (processingPayment) return
    setProcessingPayment(true)

    try {
      const result = await initializePayment(course.id)
      if (!result.checkoutUrl) {
        throw new Error('Checkout link is unavailable.')
      }

      await WebBrowser.openBrowserAsync(result.checkoutUrl, {
        showInRecents: true,
        controlsColor: colors.primary,
        toolbarColor: '#0B1020',
      })

      showAlert(
        'Checkout opened',
        'Complete the payment in your browser, then return to Klaso. We will verify the payment before unlocking access.'
      )
      await refreshPurchaseState()
    } catch (error) {
      console.error('Unable to start payment:', error)
      showAlert('Payment couldn’t start', 'Please try again in a moment.')
    } finally {
      setProcessingPayment(false)
    }
  }

  if (loading) {
    return (
      <SafeAreaView
        style={[styles.safeArea, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}
      >
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>
          Loading course details...
        </Text>
      </SafeAreaView>
    )
  }

  if (!course) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={styles.notFoundContainer}>
          <View style={[styles.notFoundIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="book-outline" size={30} color={colors.primary} />
          </View>
          <Text style={[styles.notFoundTitle, { color: colors.text }]}>Course unavailable</Text>
          <Text style={[styles.notFoundMessage, { color: colors.textMuted }]}>
            {loadError || 'This course could not be found.'}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            style={[styles.backToCoursesButton, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.enrollButtonText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    )
  }

  const canEnroll = typeof course.price === 'number' && course.price >= 0

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* Top Floating Nav Bar */}
      <View style={styles.navBar}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.navButton, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
          hitSlop={10}
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </Pressable>
        <View style={styles.navRight}>
          <Pressable
            onPress={handleBookmark}
            style={[styles.navButton, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
            hitSlop={10}
          >
            <Ionicons
              name={isBookmarked ? 'bookmark' : 'bookmark-outline'}
              size={22}
              color={isBookmarked ? '#60A5FA' : '#FFFFFF'}
            />
          </Pressable>
          <Pressable
            onPress={handleShare}
            style={[styles.navButton, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
            hitSlop={10}
          >
            <Ionicons name="share-social-outline" size={22} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Hero Course Image with Preview Tag */}
        <View style={styles.heroWrapper}>
          {course.image ? (
            <Image source={{ uri: course.image }} style={styles.heroImage} resizeMode="cover" />
          ) : (
            <View style={[styles.heroImageFallback, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name="book-outline" size={48} color={colors.primary} />
            </View>
          )}
          {course.videoUrl && (
            <Pressable
              style={styles.playButtonOverlay}
              onPress={() =>
                router.push({
                  pathname: '/screens/lesson',
                  params: { courseId: course.id, title: course.title, videoUrl: course.videoUrl },
                })
              }
            >
              <View style={[styles.playIconCircle, { backgroundColor: colors.primary }]}>
                <Ionicons name="play" size={28} color="#FFFFFF" style={{ marginLeft: 3 }} />
              </View>
              <Text style={styles.previewTag}>Open lesson</Text>
            </Pressable>
          )}
        </View>

        {/* Main Details Body */}
        <View
          style={[
            styles.contentCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.badgeRow}>
            {!!course.subject && (
              <View
                style={[
                  styles.subjectChip,
                  { backgroundColor: colors.primaryLight },
                ]}
              >
                <Text
                  style={[
                    styles.subjectChipText,
                    { color: colors.primary },
                  ]}
                >
                  {course.subject}
                </Text>
              </View>
            )}
            {!!course.level && (
              <View
                style={[
                  styles.levelChip,
                  { backgroundColor: colors.borderSubtle },
                ]}
              >
                <Text
                  style={[
                    styles.levelChipText,
                    { color: colors.textSecondary },
                  ]}
                >
                  {course.level}
                </Text>
              </View>
            )}
          </View>

          <Text style={[styles.courseTitle, { color: colors.text }]}>{course.title}</Text>
          {!!course.headline && (
            <Text style={[styles.courseHeadline, { color: colors.textSecondary }]}>
              {course.headline}
            </Text>
          )}

          {/* Social Proof Stats */}
          {(course.rating !== null || course.studentsCount !== null || course.duration) && (
            <View
              style={[
                styles.statsBar,
                { backgroundColor: colors.borderSubtle, borderColor: colors.border },
              ]}
            >
              {course.rating !== null && (
                <View style={styles.statItem}>
                  <Ionicons name="star" size={16} color="#F5A623" />
                  <Text style={[styles.statBold, { color: colors.text }]}>{course.rating}</Text>
                  {course.reviewsCount !== null && (
                    <Text style={[styles.statMuted, { color: colors.textMuted }]}>
                      ({course.reviewsCount})
                    </Text>
                  )}
                </View>
              )}
              {course.rating !== null && (course.studentsCount !== null || course.duration) && (
                <View style={[styles.statSeparator, { backgroundColor: colors.border }]} />
              )}
              {course.studentsCount !== null && (
                <View style={styles.statItem}>
                  <Ionicons name="people-outline" size={16} color={colors.textMuted} />
                  <Text style={[styles.statBold, { color: colors.text }]}>
                    {course.studentsCount}
                  </Text>
                  <Text style={[styles.statMuted, { color: colors.textMuted }]}>students</Text>
                </View>
              )}
              {course.studentsCount !== null && course.duration && (
                <View style={[styles.statSeparator, { backgroundColor: colors.border }]} />
              )}
              {!!course.duration && (
                <View style={styles.statItem}>
                  <Ionicons name="time-outline" size={16} color={colors.textMuted} />
                  <Text style={[styles.statBold, { color: colors.text }]}>{course.duration}</Text>
                </View>
              )}
            </View>
          )}

          {/* Instructor Profile */}
          {course.tutor?.name && (
            <View
              style={[
                styles.instructorCard,
                { backgroundColor: colors.borderSubtle, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.instructorSectionTitle, { color: colors.text }]}>
                Tutor profile
              </Text>
              <View style={styles.instructorHeader}>
                {course.tutor.avatar ? (
                  <Image source={{ uri: course.tutor.avatar }} style={styles.tutorAvatar} />
                ) : (
                  <View style={[styles.tutorAvatarFallback, { backgroundColor: colors.primaryLight }]}>
                    <Ionicons name="person-outline" size={20} color={colors.primary} />
                  </View>
                )}
                <View style={styles.instructorIdentity}>
                  <View style={styles.instructorNameRow}>
                    <Text style={[styles.tutorName, { color: colors.text }]} numberOfLines={1}>
                      {course.tutor.name}
                    </Text>
                    {course.tutor.verified && (
                      <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                    )}
                  </View>
                  {!!(course.tutor.subject || course.tutor.education) && (
                    <Text style={[styles.tutorTitle, { color: colors.textMuted }]} numberOfLines={2}>
                      {[course.tutor.subject, course.tutor.education].filter(Boolean).join(' • ')}
                    </Text>
                  )}
                  {course.tutor.rating !== null && course.tutor.rating !== undefined && (
                    <Text style={[styles.tutorMeta, { color: colors.primary }]}>
                      ★ {course.tutor.rating}
                      {course.tutor.reviewsCount != null ? ` · ${course.tutor.reviewsCount} reviews` : ''}
                    </Text>
                  )}
                </View>
              </View>
              {!!course.tutor.bio && (
                <Text style={[styles.tutorBio, { color: colors.textSecondary }]}>
                  {course.tutor.bio}
                </Text>
              )}
              {!!course.tutor.experience && (
                <View style={styles.instructorDetailRow}>
                  <Ionicons name="briefcase-outline" size={16} color={colors.textMuted} />
                  <Text style={[styles.instructorDetailText, { color: colors.textSecondary }]}>
                    {course.tutor.experience}
                  </Text>
                </View>
              )}
              {course.tutor.hourlyRate != null && (
                <View style={styles.instructorDetailRow}>
                  <Ionicons name="cash-outline" size={16} color={colors.textMuted} />
                  <Text style={[styles.instructorDetailText, { color: colors.textSecondary }]}>
                    ₦{Number(course.tutor.hourlyRate).toLocaleString('en-NG')} per hour
                  </Text>
                </View>
              )}
              {course.tutor.uid && course.tutor.uid !== auth.currentUser?.uid && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Message ${course.tutor.name}`}
                  onPress={() => {
                    if (!auth.currentUser) {
                      showAlert('Sign in to message this tutor', 'Sign in to start a conversation with the tutorial’s tutor.')
                      return
                    }
                    router.push({
                      pathname: '/chat',
                      params: { tutorId: course.tutor.uid, tutorName: course.tutor.name },
                    })
                  }}
                  style={[styles.messageTutorButton, { backgroundColor: colors.primaryLight }]}
                >
                  <Ionicons name="chatbubble-outline" size={17} color={colors.primary} />
                  <Text style={[styles.messageTutorText, { color: colors.primary }]}>
                    Message tutor
                  </Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Segmented Detail Tabs */}
          <View
            style={[
              styles.segmentedTabs,
              { backgroundColor: isDark ? '#1E293B' : '#F3F4F6' },
            ]}
          >
            <Pressable
              style={[
                styles.segmentTab,
                activeTab === 'overview' && [
                  styles.segmentTabActive,
                  { backgroundColor: isDark ? '#263B61' : '#FFFFFF' },
                ],
              ]}
              onPress={() => setActiveTab('overview')}
            >
              <Text
                style={[
                  styles.segmentTabText,
                  {
                    color: activeTab === 'overview' ? colors.primary : colors.textMuted,
                    fontWeight: activeTab === 'overview' ? '700' : '500',
                  },
                ]}
              >
                Overview
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.segmentTab,
                activeTab === 'curriculum' && [
                  styles.segmentTabActive,
                  { backgroundColor: isDark ? '#263B61' : '#FFFFFF' },
                ],
              ]}
              onPress={() => setActiveTab('curriculum')}
            >
              <Text
                style={[
                  styles.segmentTabText,
                  {
                    color: activeTab === 'curriculum' ? colors.primary : colors.textMuted,
                    fontWeight: activeTab === 'curriculum' ? '700' : '500',
                  },
                ]}
              >
                Curriculum ({course.curriculum.length})
              </Text>
            </Pressable>
          </View>

          {/* OVERVIEW CONTENT */}
          {activeTab === 'overview' && (
            <View style={styles.tabContentSection}>
              {course.learningPoints.length > 0 ? (
                <>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>
                    What You Will Learn
                  </Text>
                  <View style={styles.learningGrid}>
                    {course.learningPoints.map((point, index) => (
                      <View key={index} style={styles.learningRow}>
                        <Ionicons
                          name="checkmark-circle"
                          size={20}
                          color={colors.primary}
                          style={{ marginTop: 2 }}
                        />
                        <Text style={[styles.learningText, { color: colors.textSecondary }]}>
                          {point}
                        </Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                <Text style={[styles.emptyDetailsText, { color: colors.textMuted }]}>
                  The tutor hasn’t added learning outcomes yet.
                </Text>
              )}
              {course.hashtags.length > 0 && (
                <View style={styles.topicSection}>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>Topics covered</Text>
                  <View style={styles.topicList}>
                    {course.hashtags.map((tag, index) => (
                      <View
                        key={`${tag}-${index}`}
                        style={[styles.topicChip, { backgroundColor: colors.primaryLight }]}
                      >
                        <Text style={[styles.topicText, { color: colors.primary }]}>
                          {String(tag).replace(/^#/, '')}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
              {course.publishedAt && (
                <View style={styles.publishedRow}>
                  <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
                  <Text style={[styles.publishedText, { color: colors.textMuted }]}>
                    Published {formatDate(course.publishedAt)}
                  </Text>
                </View>
              )}
            </View>
          )}

          {/* CURRICULUM CONTENT */}
          {activeTab === 'curriculum' && (
            <View style={styles.tabContentSection}>
              <Text style={[styles.sectionHeading, { color: colors.text }]}>
                Lesson Modules
              </Text>
              {course.curriculum.length > 0 ? (
                <View style={styles.curriculumList}>
                  {course.curriculum.map((mod, index) => (
                    <Pressable
                      key={mod.id || index}
                      style={[
                        styles.curriculumItem,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                      onPress={() => {
                        if (mod.isFree && (mod.videoUrl || course.videoUrl)) {
                          router.push({
                            pathname: '/screens/lesson',
                            params: {
                              courseId: course.id,
                              title: mod.title,
                              videoUrl: mod.videoUrl || course.videoUrl,
                            },
                          })
                        } else if (purchaseStatus.purchased || canEnroll) {
                          handleEnroll()
                        } else {
                          showAlert('Lesson not available', 'This lesson is not available for preview. Enrol in the tutorial to continue.')
                        }
                      }}
                    >
                      <View
                        style={[
                          styles.moduleNumberBox,
                          { backgroundColor: mod.isFree ? colors.primaryLight : colors.borderSubtle },
                        ]}
                      >
                        <Ionicons
                          name={mod.isFree ? 'play' : 'lock-closed'}
                          size={16}
                          color={mod.isFree ? colors.primary : colors.textMuted}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.moduleTitle, { color: colors.text }]}>
                          {mod.title}
                        </Text>
                        {!!mod.duration && (
                          <Text style={[styles.moduleDuration, { color: colors.textMuted }]}>
                            {mod.duration}
                          </Text>
                        )}
                      </View>
                      {mod.isFree && (
                        <View
                          style={[
                            styles.freeBadge,
                            { backgroundColor: colors.primaryLight },
                          ]}
                        >
                          <Text
                            style={[
                              styles.freeBadgeText,
                              { color: colors.primary },
                            ]}
                          >
                            FREE PREVIEW
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              ) : (
                <Text style={[styles.emptyDetailsText, { color: colors.textMuted }]}>
                  No lesson modules have been added to this course yet.
                </Text>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Sticky Bottom Enrollment Bar */}
      <View
        style={[
          styles.bottomCheckoutBar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
          },
        ]}
      >
        <View style={styles.priceColumn}>
          <Text style={[styles.totalLabel, { color: colors.textMuted }]}>
            Total Course Price
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text style={[styles.coursePriceBig, { color: colors.text }]}>
              {canEnroll ? `₦${course.price.toLocaleString()}` : 'Unavailable'}
            </Text>
            {canEnroll && course.originalPrice && (
              <Text style={[styles.originalPriceCross, { color: colors.textMuted }]}>
                ₦{course.originalPrice.toLocaleString()}
              </Text>
            )}
          </View>
        </View>

        <Pressable
          accessibilityState={{ disabled: !canEnroll && !purchaseStatus.purchased || processingPayment }}
          disabled={(!canEnroll && !purchaseStatus.purchased) || processingPayment}
          style={[
            styles.enrollButton,
            { backgroundColor: colors.primary, opacity: (canEnroll || purchaseStatus.purchased) && !processingPayment ? 1 : 0.55 },
          ]}
          onPress={handleEnroll}
        >
          <Text style={styles.enrollButtonText}>
            {processingPayment ? 'Processing...' : purchaseStatus.purchased ? 'Open Tutorial' : canEnroll ? 'Buy Tutorial' : 'Unavailable'}
          </Text>
          {canEnroll || purchaseStatus.purchased ? <Ionicons name="arrow-forward" size={18} color="#FFFFFF" /> : null}
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  loadingText: { marginTop: 12, fontSize: 13 },
  notFoundContainer: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 28,
  },
  notFoundIcon: {
    alignItems: 'center',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    marginBottom: 16,
    width: 56,
  },
  notFoundTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  notFoundMessage: { fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  backToCoursesButton: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    marginTop: 18,
    minHeight: 44,
    paddingHorizontal: 24,
  },

  navBar: {
    position: 'absolute',
    top: 48,
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  navButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navRight: {
    flexDirection: 'row',
    gap: 8,
  },

  scrollContent: {
    paddingBottom: 110,
  },

  heroWrapper: {
    height: 240,
    width: '100%',
    position: 'relative',
    backgroundColor: '#0B1020',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroImageFallback: {
    alignItems: 'center',
    height: '100%',
    justifyContent: 'center',
    width: '100%',
  },
  playButtonOverlay: {
    position: 'absolute',
    bottom: 20,
    left: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 24,
  },
  playIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1D4ED8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewTag: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },

  contentCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: -16,
    padding: 20,
    borderTopWidth: 1,
  },

  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  subjectChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  subjectChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  levelChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  levelChipText: {
    fontSize: 11,
    fontWeight: '600',
  },

  courseTitle: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 26,
    marginBottom: 6,
  },
  courseHeadline: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },

  statsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statBold: {
    fontSize: 13,
    fontWeight: '700',
  },
  statMuted: {
    fontSize: 12,
  },
  statSeparator: {
    width: 1,
    height: 20,
  },

  instructorCard: {
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
    marginBottom: 18,
    padding: 14,
  },
  instructorHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  instructorSectionTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  instructorIdentity: {
    flex: 1,
  },
  instructorNameRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  tutorAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#0F172A',
  },
  tutorAvatarFallback: {
    alignItems: 'center',
    borderRadius: 25,
    height: 50,
    justifyContent: 'center',
    width: 50,
  },
  tutorName: {
    fontSize: 15,
    fontWeight: '800',
  },
  tutorTitle: {
    fontSize: 11,
    marginTop: 2,
  },
  tutorMeta: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
  },
  tutorBio: {
    fontSize: 13,
    lineHeight: 19,
  },
  instructorDetailRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  instructorDetailText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  messageTutorButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 7,
    minHeight: 38,
    paddingHorizontal: 12,
  },
  messageTutorText: {
    fontSize: 12,
    fontWeight: '700',
  },

  segmentedTabs: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    marginBottom: 16,
  },
  segmentTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 9,
  },
  segmentTabActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentTabText: {
    fontSize: 13,
  },

  tabContentSection: {
    gap: 12,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 6,
    marginBottom: 8,
  },
  learningGrid: {
    gap: 10,
  },
  topicSection: {
    gap: 8,
  },
  topicList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  topicChip: {
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  topicText: {
    fontSize: 12,
    fontWeight: '600',
  },
  publishedRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    marginTop: 8,
  },
  publishedText: {
    fontSize: 12,
  },
  emptyDetailsText: {
    fontSize: 13,
    lineHeight: 19,
  },
  learningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  learningText: {
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },

  guaranteeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  guaranteeTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  guaranteeSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },

  curriculumList: {
    gap: 10,
  },
  curriculumItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  moduleNumberBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  moduleDuration: {
    fontSize: 12,
    marginTop: 2,
  },
  freeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  freeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },

  bottomCheckoutBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  priceColumn: {
    gap: 2,
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  coursePriceBig: {
    fontSize: 22,
    fontWeight: '900',
  },
  originalPriceCross: {
    fontSize: 13,
    textDecorationLine: 'line-through',
  },
  enrollButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 24,
    height: 48,
    borderRadius: 14,
  },
  enrollButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
})
