const ROSTERS_BY_CODE = Object.freeze({
  // Seed sides
  MM: [
    'Aryan Mehta',
    'Kabir Sen',
    'Ishaan Verma',
    'Rudra Nair',
    'Vivaan Shah',
    'Arjun Pillai',
    'Neel Kapadia',
    'Dhruv Menon',
    'Sahil Khan',
    'Rohan Bhatt',
    'Yash Deshmukh',
  ],
  DD: [
    'Luke Ferreira',
    'Marcus Dsouza',
    'Aditya Rane',
    'Kunal Chopra',
    'Varun Sethi',
    'Nikhil Arora',
    'Rehan Qureshi',
    'Tanmay Joshi',
    'Pranav Gill',
    'Sameer Kohli',
    'Josh Pereira',
  ],
  BB: [
    'Rohan Iyer',
    'Siddharth Rao',
    'Karthik Nair',
    'Aniket Sharma',
    'Pranav Hegde',
    'Manoj Tiwari',
    'Vivek Kamath',
    'Akhil Shetty',
    'Sandeep Gowda',
    'Tejas Acharya',
    'Nitin Raj',
  ],
  CC: [
    'Surya Prakash',
    'Vignesh Raman',
    'Ashwin Kumar',
    'Balaji Natarajan',
    'Karthik Subramanian',
    'Dinesh Raj',
    'Gopal Krishnan',
    'Harish Venkat',
    'Jeeva Anand',
    'Kiran Prasad',
    'Lokesh Murali',
  ],
  // Demo simulator sides
  KBS: [
    'Arjun Rao',
    'Vikram Iyer',
    'Rohan Kapoor',
    'Sanjay Menon',
    'Aditya Kulkarni',
    'Kabir Shah',
    'Nikhil Verma',
    'Rahul Nair',
    'Yash Patel',
    'Manav Joshi',
    'Ishaan Reddy',
  ],
  KBB: [
    'Dev Malhotra',
    'Karan Bedi',
    'Aryan Gill',
    'Suresh Pillai',
    'Ritwik Das',
    'Naveen Kumar',
    'Harsh Vora',
    'Om Prakash',
    'Varun Shetty',
    'Zaid Khan',
    'Tushar Bhat',
  ],
})

const FALLBACK_ROSTERS = Object.freeze({
  home: Object.freeze([
    'Aarav Sharma',
    'Dev Patel',
    'Ishaan Rao',
    'Kabir Nair',
    'Rohan Mehta',
    'Vivaan Kapoor',
    'Arjun Iyer',
    'Neel Verma',
    'Sahil Khan',
    'Dhruv Menon',
    'Yash Deshmukh',
  ]),
  away: Object.freeze([
    'Lucas Fernandes',
    'Marcus Dsouza',
    'Aditya Rane',
    'Kunal Chopra',
    'Varun Sethi',
    'Nikhil Arora',
    'Rehan Qureshi',
    'Tanmay Joshi',
    'Pranav Gill',
    'Sameer Kohli',
    'Josh Pereira',
  ]),
})

export function getRoster(team, side = 'home') {
  const code = typeof team?.code === 'string' ? team.code.toUpperCase() : null
  if (code && ROSTERS_BY_CODE[code]?.length === 11) {
    return ROSTERS_BY_CODE[code]
  }
  return side === 'away' ? FALLBACK_ROSTERS.away : FALLBACK_ROSTERS.home
}

export function getBowlers(roster) {
  return roster.slice(6, 11)
}

export function getFielders(roster) {
  return roster
}
