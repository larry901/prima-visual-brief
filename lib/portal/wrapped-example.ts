import type { WrappedNotionSummary, WrappedRecord, WrappedSuggestion } from './wrapped'
import { WRAPPED_YEAR } from './wrapped'

/**
 * Fictional realtor used for staff preview, tests, and screenshots.
 * Not a client. Do not replace these with real names, emails, or links.
 */
export const WRAPPED_EXAMPLE = {
  name: 'Maya Reyes',
  company: 'Reyes Home Group',
  email: 'maya.reyes@example.com',
  schedulingLink: 'https://example.com/schedule/reyes-home-group',
} as const

export function exampleWrappedRecord(): WrappedRecord {
  return {
    clientId: 0,
    year: WRAPPED_YEAR,
    published: true,
    headline: 'Your year on film.',
    awardText: 'The early-morning specialist',
    videoMessageUrl: null,
    stats: {
      shoots: 14,
      shootsDetail: '9 as a team, 5 solo',
      shootsOverridden: true,
      videosDelivered: 22,
      videosDeliveredOverridden: true,
      reels: 9,
      reelsOverridden: true,
      walkthroughs: 11,
      walkthroughsOverridden: true,
      neighborhoods: ['The Heights', 'Montrose', 'Rice Military'],
      topVideoTitle: 'Cortlandt at dawn',
      topVideoDetail: 'March 2, 2026 · Walkthrough',
      topVideoThumbnail: '/wrapped/example-hero.jpg',
      topVideoOverridden: true,
      listingsFilmed: 14,
      shareCardName: 'person',
      // Generic stock photos of houses. Not a client's listings.
      topListings: [
        { title: 'Heights Bungalow', views: '48.2K', thumbnail: '/wrapped/example-heights.jpg' },
        { title: 'Montrose Townhome', views: '36.4K', thumbnail: '/wrapped/example-montrose.jpg' },
        { title: 'Memorial Contemporary', views: '29.1K', thumbnail: '/wrapped/example-memorial.jpg' },
        { title: 'Rice Military Loft', views: '21.7K', thumbnail: '/wrapped/example-rice.jpg' },
        { title: 'Garden Oaks Cottage', views: '18.5K', thumbnail: '/wrapped/example-oaks.jpg' },
      ],
    },
    shareTokenHash: null,
    shareTokenCipher: null,
    updatedAt: '2026-12-01T15:00:00.000Z',
  }
}

export function exampleNotionSummary(): WrappedNotionSummary {
  return {
    linked: true,
    available: true,
    typeFieldFound: true,
    videosDelivered: 22,
    reels: 9,
    walkthroughs: 11,
    note: 'Example only. A few videos may be missing from Notion. Check these counts before you publish.',
    candidates: [
      {
        id: 'example-cortlandt',
        title: 'Cortlandt at dawn',
        date: '2026-03-02',
        dateLabel: 'March 2, 2026',
        status: 'Completed',
        videoType: 'Walkthrough',
        url: 'https://example.com/videos/cortlandt',
        detail: 'March 2, 2026 · Walkthrough',
      },
      {
        id: 'example-yale-reel',
        title: 'Yale Street reel',
        date: '2026-06-18',
        dateLabel: 'June 18, 2026',
        status: 'Completed',
        videoType: 'Reel',
        url: 'https://example.com/videos/yale-reel',
        detail: 'June 18, 2026 · Reel',
      },
    ],
    edits: [
      {
        id: 'example-cortlandt',
        title: 'Cortlandt at dawn',
        status: 'Completed',
        videoType: 'Walkthrough',
        shotOn: '2026-03-02',
        completedOn: '2026-03-08',
        url: 'https://example.com/videos/cortlandt',
        counted: true,
        reason: 'Counted',
      },
      {
        id: 'example-yale-reel',
        title: 'Yale Street reel',
        status: 'Completed',
        videoType: 'Reel',
        shotOn: '2026-06-18',
        completedOn: '2026-06-22',
        url: 'https://example.com/videos/yale-reel',
        counted: true,
        reason: 'Counted',
      },
      {
        id: 'example-still-editing',
        title: 'Heights bungalow',
        status: 'Edit Started',
        videoType: 'Walkthrough',
        shotOn: '2026-11-02',
        completedOn: null,
        url: null,
        counted: false,
        reason: 'Not delivered yet',
      },
    ],
  }
}

export function exampleSuggestion(): WrappedSuggestion {
  return {
    shoots: 14,
    videosDelivered: 22,
    reels: 9,
    walkthroughs: 11,
    typeFieldFound: true,
  }
}
