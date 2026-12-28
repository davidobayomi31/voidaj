// The questions VOIDAJ starts with (Nuel, Dec 26: a few at a time, when
// they make sense, always skippable). Founders change these and add their
// own in Admin (server/asks.js). `tags` on an answer are added to the
// person's interests, which is what suggestions are made from.
export const ASK_PLACES = [['home', 'Home'], ['explore', 'Explore'], ['events', 'Events'], ['jobs', 'Quick Jobs'], ['communities', 'Communities'], ['businesses', 'Businesses']]
const opt = (id, label, ...tags) => ({ id, label, tags })
export const ASKS = [
  { id: 'events-kind', place: 'events', words: 'What kinds of events do you like?', many: true, options: [opt('music', 'Music and nightlife', 'music'), opt('business', 'Business and networking', 'business', 'networking'), opt('food', 'Food', 'food'), opt('sport', 'Sport and fitness', 'sport', 'fitness'), opt('arts', 'Arts and culture', 'art'), opt('learning', 'Classes and workshops', 'learning')] },
  { id: 'jobs-why', place: 'jobs', words: 'What brings you to Quick Jobs?', many: true, options: [opt('work', 'Looking for work'), opt('offer', 'Offering a service'), opt('hire', 'Hiring someone'), opt('volunteer', 'Volunteering')] },
  { id: 'communities-kind', place: 'communities', words: 'Which communities would you join?', many: true, options: [opt('local', 'My area', 'community'), opt('work', 'Work and business', 'business', 'networking'), opt('hobby', 'Hobbies and creative', 'art', 'music'), opt('learning', 'Learning', 'learning'), opt('sport', 'Sport and fitness', 'sport', 'fitness')] },
  { id: 'businesses-kind', place: 'businesses', words: 'What are you usually looking for?', many: true, options: [opt('food', 'Food and drink', 'food'), opt('fashion', 'Fashion and beauty', 'fashion'), opt('home', 'Home and repairs'), opt('events', 'Event services'), opt('tech', 'Phones and tech', 'tech'), opt('health', 'Health and fitness', 'health', 'fitness')] },
  { id: 'explore-kind', place: 'explore', words: 'What do you want to discover?', many: true, options: [opt('people', 'People'), opt('places', 'Places near me'), opt('events', 'Events'), opt('work', 'Work'), opt('ideas', 'New hobbies', 'learning')] },
  // The slower ones: written and ready, off until founders want them.
  { id: 'learn-next', place: 'home', after: 1, off: true, words: 'What would you like to learn?', many: true, options: [opt('tech', 'Tech and coding', 'tech', 'coding'), opt('business', 'Running a business', 'entrepreneurship'), opt('creative', 'Something creative', 'art', 'photography'), opt('cooking', 'Cooking', 'food'), opt('farming', 'Farming', 'farming')] },
  { id: 'aim', place: 'home', after: 7, off: true, words: 'What are you working towards?', many: false, options: [opt('job', 'A new job'), opt('business', 'My own business', 'entrepreneurship'), opt('friends', 'New friends', 'community'), opt('skill', 'A new skill', 'learning'), opt('fun', 'Nothing, just enjoying it')] },
  { id: 'suggestions-good', place: 'home', after: 30, off: true, words: 'How good are the suggestions you see?', many: false, options: [opt('good', 'Good'), opt('ok', 'Okay'), opt('off', 'Not for me')] },
  { id: 'still-into', place: 'home', after: 90, every: 90, off: true, words: 'Anything new you’re into?', many: true, options: [opt('music', 'Music', 'music'), opt('tech', 'Tech', 'tech'), opt('fitness', 'Fitness', 'fitness'), opt('travel', 'Travel', 'travel'), opt('food', 'Food', 'food'), opt('film', 'Film & TV', 'film')] },
]
