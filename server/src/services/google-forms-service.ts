import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';

// Google Forms API scopes
const SCOPES = [
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly'
];

// Store tokens (in production, use a database)
let oauth2Client: OAuth2Client | null = null;
let isAuthenticated = false;

/**
 * Initialize OAuth2 client
 */
export function initOAuth2Client(): OAuth2Client {
  if (oauth2Client) return oauth2Client;

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || '';

  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth credentials not configured');
  }

  oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

  // Load saved tokens if available
  const savedTokens = process.env.GOOGLE_TOKENS;
  if (savedTokens) {
    try {
      const tokens = JSON.parse(savedTokens);
      oauth2Client.setCredentials(tokens);
      isAuthenticated = true;
    } catch (err) {
      console.error('Error loading saved tokens:', err);
    }
  }

  return oauth2Client;
}

/**
 * Get authentication URL for Google OAuth
 */
export function getAuthUrl(): string {
  const client = initOAuth2Client();

  return client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent'
  });
}

/**
 * Handle OAuth callback and exchange code for tokens
 */
export async function handleOAuthCallback(code: string): Promise<{ success: boolean; error?: string }> {
  try {
    const client = initOAuth2Client();
    const { tokens } = await client.getToken(code);

    client.setCredentials(tokens);
    isAuthenticated = true;

    console.log('✅ Google OAuth authenticated');
    console.log('OAuth tokens received (redacted for security)');

    return { success: true };
  } catch (error: any) {
    console.error('OAuth error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Check if authenticated
 */
export function isGoogleAuthenticated(): boolean {
  return isAuthenticated && oauth2Client?.credentials?.access_token !== undefined;
}

/**
 * Get the OAuth client
 */
export function getOAuthClient(): OAuth2Client | null {
  return oauth2Client;
}

/**
 * Create a shift confirmation form
 */
export async function createShiftConfirmationForm(
  shiftId: string,
  shiftDate: string,
  employees: Array<{ id: string; fullName: string }>
): Promise<{ formId: string; formUrl: string; error?: string }> {
  if (!isGoogleAuthenticated() || !oauth2Client) {
    return { formId: '', formUrl: '', error: 'Not authenticated with Google' };
  }

  try {
    const forms = google.forms({ version: 'v1', auth: oauth2Client });

    // Create form
    const createResponse = await forms.forms.create({
      requestBody: {
        info: {
          title: `אישור הגעה למשמרת - ${shiftDate}`,
          documentTitle: `משמרת ${shiftDate}`
        }
      }
    });

    const formId = createResponse.data.formId || '';
    const formUrl = `https://docs.google.com/forms/d/${formId}/viewform`;

    // Add questions to the form
    await forms.forms.batchUpdate({
      formId,
      requestBody: {
        requests: [
          // Add employee name question (hidden, pre-filled)
          {
            createItem: {
              item: {
                title: 'שם העובד',
                description: 'שם העובד',
                questionItem: {
                  question: {
                    required: true,
                    textQuestion: {
                      paragraph: false
                    }
                  }
                }
              },
              location: {
                index: 0
              }
            }
          },
          // Add confirmation question
          {
            createItem: {
              item: {
                title: `היי! האם אתה זמין לעבודה בתאריך ${shiftDate}?`,
                description: 'אנא אשר את זמינותך למשמרת',
                questionItem: {
                  question: {
                    required: true,
                    choiceQuestion: {
                      type: 'RADIO',
                      options: [
                        { value: 'כן' },
                        { value: 'לא' }
                      ],
                      shuffle: false
                    }
                  }
                }
              },
              location: {
                index: 1
              }
            }
          }
        ]
      }
    });

    console.log(`📝 Form created: ${formId}`);

    return { formId, formUrl };
  } catch (error: any) {
    console.error('Error creating form:', error);
    return { formId: '', formUrl: '', error: error.message };
  }
}

/**
 * Get form responses
 */
export async function getFormResponses(formId: string): Promise<{
  responses: Array<{
    responseId: string;
    employeeName: string;
    answer: 'yes' | 'no' | 'pending';
    timestamp: string;
  }>;
  error?: string
}> {
  if (!isGoogleAuthenticated() || !oauth2Client) {
    return { responses: [], error: 'Not authenticated with Google' };
  }

  try {
    const forms = google.forms({ version: 'v1', auth: oauth2Client });

    const response = await forms.forms.responses.list({
      formId
    });

    const responses = (response.data.responses || []).map(resp => {
      const answers = resp.answers || {};
      const answerKeys = Object.keys(answers);

      let employeeName = '';
      let answer: 'yes' | 'no' | 'pending' = 'pending';

      // Parse answers
      for (const key of answerKeys) {
        const ans = answers[key];
        if (ans.textAnswers?.answers?.[0]?.value) {
          const value = ans.textAnswers.answers[0].value;
          if (value === 'כן' || value.toLowerCase() === 'yes') {
            answer = 'yes';
          } else if (value === 'לא' || value.toLowerCase() === 'no') {
            answer = 'no';
          } else {
            employeeName = value;
          }
        }
      }

      return {
        responseId: resp.responseId || '',
        employeeName,
        answer,
        timestamp: resp.createTime || new Date().toISOString()
      };
    });

    return { responses };
  } catch (error: any) {
    console.error('Error getting form responses:', error);
    return { responses: [], error: error.message };
  }
}

/**
 * Set up a watch for form responses (webhook)
 * Note: This requires proper webhook configuration
 */
export async function setupFormWatch(formId: string, webhookUrl: string): Promise<{ watchId?: string; error?: string }> {
  if (!isGoogleAuthenticated() || !oauth2Client) {
    return { error: 'Not authenticated with Google' };
  }

  try {
    const forms = google.forms({ version: 'v1', auth: oauth2Client });

    const watchResponse = await forms.forms.watches.create({
      formId,
      requestBody: {
        watch: {
          target: {
            topic: {
              topicName: webhookUrl
            }
          },
          eventType: 'RESPONSES'
        }
      }
    });

    const watchId = watchResponse.data.id || `watch_${Date.now()}`;
    console.log(`👀 Watch created for form ${formId}: ${watchId}`);
    return { watchId };
  } catch (error: any) {
    console.error('Error setting up watch:', error);
    return { error: error.message };
  }
}

export { oauth2Client };
