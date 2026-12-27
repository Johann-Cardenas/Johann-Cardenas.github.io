// Road rides in cities that had only runs.
import { R } from './kit.mjs';
export const RIDE = [
  { id: 'washington-dc', name: 'Washington', st: 'DC', hub: 'Lincoln Memorial', routes: [
    R('mount-vernon', 'Mount Vernon Trail to Belle Haven', 'Along the Potomac to the brick streets of Old Town', 'Weekday mornings in spring', 'The river trail north of Old Town is closed for rebuilding since December 2026: this course goes around it by Potomac Yard. Wooden bridges get slick when wet.', 'Metro to Foggy Bottom, 1.5 km away', `
Lincoln Memorial | 38.8893,-77.0502 | Opened in 1922, at the end of the Mall
Gravelly Point | 38.8645,-77.0405 | Planes land right over the lawn
Old Town Alexandria | 38.8045,-77.0395 | Brick streets by the river, with cafes
Belle Haven Park | 38.7775,-77.0520 | Water and restrooms by the marsh, turn back`, [0, 1, [38.8393, -77.0483], [38.8230, -77.0483], 2, -3, 2, [38.8230, -77.0483], [38.8393, -77.0483], 1, 0]),
    R('rock-creek', 'Rock Creek and Beach Drive', 'Up the wooded valley that cuts through the city', 'Any morning. Upper Beach Drive has long stretches without cars', 'The path by the zoo is narrow. Watch for deer at dawn.', 'Metro to Foggy Bottom, 1.5 km away', `
Lincoln Memorial | 38.8893,-77.0502 | Opened in 1922, at the end of the Mall
Thompson Boat Center | 38.9005,-77.0580 | Rowers and kayaks where the creek meets the river
Peirce Mill | 38.9403,-77.0520 | Stone grist mill from the 1820s
Military Road | 38.9610,-77.0415 | Start of the quiet upper valley
Candy Cane City | 38.9870,-77.0618 | Playground park over the Maryland line, turn back`, 'ob'),
    R('capital-crescent', 'Capital Crescent Trail', 'An old railroad line above the river, up to Bethesda', 'Weekdays. Weekends are crowded', 'A gentle climb all the way out. Keep right and call before you pass.', 'Metro to Foggy Bottom, 1.5 km away', `
Lincoln Memorial | 38.8893,-77.0502 | Opened in 1922, at the end of the Mall
Georgetown Waterfront Park | 38.9025,-77.0640 | Last cafes before the trail
Fletcher’s Cove | 38.9187,-77.1020 | Boats for hire between canal and river
Dalecarlia | 38.9406,-77.1152 | Reservoir woods at the state line
Bethesda | 38.9812,-77.0975 | Coffee and restaurants, turn back`, 'ob'),
  ] },
  { id: 'seattle', name: 'Seattle', st: 'WA', hub: 'Gas Works Park', routes: [
    R('burke-gilman', 'Burke-Gilman Trail to Bothell', 'Car-free railroad grade along Lake Washington', 'Dry mornings, May to September', 'Tree roots lift the pavement in places. Driveways cross the path north of the city.', 'Bus 62 to Gas Works Park, or the link station at the U District', `
Gas Works Park | 47.6456,-122.3344 | Old gas plant with the best skyline view
University of Washington | 47.6530,-122.3060 | Behind the campus, under big trees
Matthews Beach Park | 47.6965,-122.2725 | Swimming beach with water and restrooms
Log Boom Park | 47.7579,-122.2640 | Pier at the north end of the lake
Bothell Landing | 47.7585,-122.2095 | Footbridge over the Sammamish River, turn back`, [0, 1, 2, [47.7535, -122.2759], 3, -4, 3, [47.7535, -122.2759], 2, 1, 0]),
    R('mercer-island', 'Mercer Island Loop', 'Over the floating bridge and around the island', 'Early on weekends, when the local riders are out', 'East Mercer Way is narrow, with blind curves: single file and lights on. The bridge path is windy.', 'Bus 27 to Leschi, or street parking', `
Leschi Park | 47.6015,-122.2865 | Marina and a bakery on the lake
Lacey V. Murrow Bridge | 47.5896,-122.2722 | Floating bridge with a separate path
Luther Burbank Park | 47.5910,-122.2265 | Lake views, water and restrooms
Clarke Beach Park | 47.5335,-122.2156 | South tip, half way round
West Mercer Way | 47.5508,-122.2306 | Forest curves above the lake`, [0, 1, 2, [47.5782, -122.2128], [47.5537, -122.2126], [47.5315, -122.2190], [47.5316, -122.2381], [47.5508, -122.2306], [47.5807, -122.2486], 1, 0]),
    R('alki', 'Waterfront to Alki and Lincoln Park', 'The city waterfront, then the beach with the skyline', 'Late afternoon in summer, for the sunset', 'Trucks and rails around the port: stay on the path and cross rails straight.', 'Walk from Seattle Center or Pike Place', `
Olympic Sculpture Park | 47.6153,-122.3553 | Art above the bay, free
Pier 62 | 47.6090,-122.3445 | New waterfront below Pike Place Market
Spokane Street Swing Bridge | 47.5712,-122.3530 | Low bridge that swings open for ships
Alki Beach | 47.5817,-122.4052 | Sand, cafes and the skyline
Alki Point Lighthouse | 47.5763,-122.4206 | Lighthouse from 1913
Lincoln Park | 47.5388,-122.3955 | Forest and shore, turn back at the north end`, [0, 1, 2, [47.5949, -122.3880], 3, 4, -5, 4, 3, [47.5949, -122.3880], 2, 1, 0]),
  ] },
  { id: 'boston', name: 'Boston', st: 'MA', hub: 'Hatch Shell, Charles River Esplanade', routes: [
    R('charles-river', 'Charles River Loop to Watertown', 'Both banks of the river, past Harvard and MIT', 'Before 9 am, or Sundays, when Memorial Drive closes to cars in season', 'Narrow and rooty in places on the Boston side. Crowds for the rowing races in October.', 'Red Line to Charles/MGH', `
Hatch Shell | 42.3573,-71.0738 | Home of the July 4 concert
Boston University Bridge | 42.3528,-71.1105 | Trains, cars and boats cross here
Herter Park | 42.3690,-71.1310 | Lawns and a boathouse
Watertown Square | 42.3655,-71.1855 | Turn to the north bank
Weeks Footbridge | 42.3688,-71.1180 | Brick bridge by Harvard
Massachusetts Institute of Technology | 42.3575,-71.0915 | The best view of Back Bay
Museum of Science | 42.3677,-71.0710 | On the old dam`),
    R('minuteman', 'Minuteman Bikeway to Bedford', 'The rail trail where the Revolution began', 'Fall weekdays, for the color', 'Very popular on weekends. Many street crossings in Arlington.', 'Red Line to Alewife', `
Alewife Station | 42.3955,-71.1420 | End of the Red Line, with bike cages
Spy Pond | 42.4088,-71.1500 | Pond in Arlington, once cut for ice
Arlington Center | 42.4129,-71.1518 | Shops where the trail crosses the avenue
Lexington Battle Green | 42.4495,-71.2310 | First shots of April 19, 1775
Bedford Depot Park | 42.4870,-71.2765 | Old rail car and cafe, turn back`, [0, 1, 2, [42.4254, -71.1862], [42.4296, -71.2037], 3, -4, 3, [42.4296, -71.2037], [42.4254, -71.1862], 2, 1, 0]),
    R('emerald-necklace', 'The Emerald Necklace', 'Olmsted’s chain of parks, from the Common to the Arboretum', 'May, for the lilacs', 'Paths come and go: short street links between the parks. Walk the bike in the Public Garden.', 'Green Line to Arlington', `
Commonwealth Avenue Mall | 42.3524,-71.0762 | Statues under old elms
Back Bay Fens | 42.3430,-71.0935 | Gardens behind Fenway Park
Jamaica Pond | 42.3180,-71.1168 | Kettle pond with a boathouse
Arnold Arboretum | 42.3075,-71.1195 | Trees from all over the world, free
Forest Hills | 42.3005,-71.1140 | Orange Line station with bike parking
Southwest Corridor Park | 42.3210,-71.1017 | Car-free path back to Back Bay`, [0, 1, 2, 3, [42.3003, -71.1229], [42.2931, -71.1292, 1], [42.3003, -71.1229], 4, 5, 0]),
  ] },
  { id: 'philadelphia', name: 'Philadelphia', st: 'PA', hub: 'Philadelphia Museum of Art', routes: [
    R('schuylkill-river', 'Schuylkill River Trail to Conshohocken', 'The river trail through Manayunk and the woods', 'Weekday mornings', 'Fine gravel beside the canal in Manayunk: Main Street runs next to it. Crowded by Boathouse Row on weekends.', 'Bus 38 or 43 to the museum', `
Philadelphia Museum of Art | 39.9656,-75.1810 | The steps from Rocky
Boathouse Row | 39.9695,-75.1875 | Victorian rowing clubs
Falls Bridge | 40.0085,-75.1980 | Steel bridge from 1895
Manayunk | 40.0255,-75.2255 | Mill town with cafes, by the canal
Conshohocken | 40.0716,-75.3055 | Coffee by the trail, turn back`, [0, 1, [39.9848, -75.2033], 2, 3, [40.0592, -75.2649], -4, [40.0592, -75.2649], 3, 2, [39.9848, -75.2033], 1, 0]),
    R('fairmount-park', 'West Fairmount Park Hills', 'Mansions, skyline views and quiet park roads', 'Spring, for the cherry blossoms', 'Rolling, with two real climbs. Park roads have some traffic at rush hour.', 'Bus 38 or 43 to the museum', `
Philadelphia Museum of Art | 39.9656,-75.1810 | The steps from Rocky
Please Touch Museum | 39.9795,-75.2092 | Memorial Hall, left from the 1876 world’s fair
Belmont Plateau | 39.9905,-75.2125 | The skyline on a green hill
Falls Bridge | 40.0085,-75.1980 | Steel bridge from 1895
Laurel Hill Cemetery | 40.0015,-75.1905 | Cliffs above Kelly Drive
Boathouse Row | 39.9695,-75.1875 | Victorian rowing clubs`, [0, 1, 2, 3, [39.9953, -75.1920], [39.9848, -75.2033], 5, 0]),
    R('valley-forge', 'Valley Forge and the River', 'Around the winter camp of 1777, then along the river', 'October, or any weekday', 'Hilly inside the park. Little shade on the open fields.', 'By car: Betzwood lot, or Regional Rail to Norristown', `
Betzwood | 40.1090,-75.4200 | Picnic area with water and restrooms
Washington’s Headquarters | 40.1022,-75.4615 | Stone house he rented from a miller
National Memorial Arch | 40.0918,-75.4385 | Arch from 1917, seen for miles
Washington Memorial Chapel | 40.1035,-75.4360 | Carillon and stained glass
Norristown Riverfront Park | 40.1156,-75.3542 | Turn back by the dam`, [0, 1, 2, 3, 0, -4, 0]),
  ] },
  { id: 'austin', name: 'Austin', st: 'TX', hub: 'Auditorium Shores, Lady Bird Lake', routes: [
    R('walnut-creek', 'Southern Walnut Creek Trail', 'East Austin, then a wide concrete trail in the woods', 'October to April, mornings', 'No water on the trail. Hot and open in summer.', 'Buses to South 1st and Riverside', `
Auditorium Shores | 30.2602,-97.7501 | Lawn with the downtown view
Plaza Saltillo | 30.2620,-97.7270 | Food and coffee by the rail station
Govalle Park | 30.2600,-97.6902 | Trailhead with water
Southern Walnut Creek | 30.2902,-97.6570 | Bridges over the creek
Daffan Lane | 30.3256,-97.6340 | End of the trail, turn back`, [0, 1, 2, [30.2902, -97.6570], [30.3061, -97.6489], -4, [30.3061, -97.6489], [30.2902, -97.6570], 2, 1, 0]),
    R('shoal-creek-mueller', 'Shoal Creek, Mueller and the University', 'Quiet streets and creeks around central Austin', 'Sunday mornings', 'Mostly streets with bike lanes. The creek path floods after storms.', 'Buses to South 1st and Riverside', `
Auditorium Shores | 30.2602,-97.7501 | Lawn with the downtown view
Pease Park | 30.2815,-97.7520 | Oaks by the creek
Beverly S. Sheffield Northwest District Park | 30.3485,-97.7422 | Ponds and shade, with water
Mueller Lake Park | 30.2975,-97.7070 | Lake and sculptures on the old airport
University of Texas Tower | 30.2861,-97.7394 | The campus landmark, from 1937
Texas State Capitol | 30.2747,-97.7404 | Pink granite dome from 1888`),
  ] },
  { id: 'denver', name: 'Denver', st: 'CO', hub: 'Confluence Park', routes: [
    R('cherry-creek', 'Cherry Creek Trail to the Dam', 'From downtown to the reservoir, without a red light', 'Mornings. Thunderstorms come after noon in summer', 'The trail is below street level and floods in storms. Walkers keep to their own side downtown.', 'Walk from Union Station', `
Confluence Park | 39.7548,-105.0075 | Kayaks where the two rivers meet
Four Mile Historic Park | 39.7035,-104.9290 | The oldest house in Denver, from 1859
Garland Park | 39.6951,-104.9172 | Lake, water and restrooms
Cherry Creek Dam | 39.6489,-104.8628 | Lake and mountains from the top, turn back`, 'ob'),
    R('south-platte', 'South Platte to Littleton', 'Down the river past gardens and the whitewater runs', 'September and October', 'The path between 9th and 13th Avenue is being rebuilt until 2027: follow the detour signs.', 'Walk from Union Station', `
Confluence Park | 39.7548,-105.0075 | Kayaks where the two rivers meet
Empower Field at Mile High | 39.7441,-105.0180 | Home of the Broncos
Ruby Hill Park | 39.6855,-105.0038 | Hill with the downtown view
Hudson Gardens | 39.6039,-105.0228 | Gardens, coffee and restrooms
South Platte Park | 39.5790,-105.0375 | Ponds full of birds, turn back`, 'ob'),
    R('lookout-mountain', 'Golden and Lookout Mountain', 'The hairpins every Denver rider knows', 'Weekday mornings, April to October', 'A 400 m climb at a steady 6 percent. Cars share the road: lights on, and take the way down slowly.', 'By car: free lots by Clear Creek, or RTD to Golden', `
Golden | 39.7555,-105.2211 | Old town arch and cafes
Pillars of the Lariat | 39.7425,-105.2365 | Stone gates where the climb begins
Buffalo Bill Museum and Grave | 39.7325,-105.2388 | Top of the climb, with water
Clear Creek Trail | 39.7732,-105.1571 | Easy path under the mesas
Prospect Park | 39.7752,-105.1224 | Ponds in Wheat Ridge, turn back`, [0, [39.7404, -105.2285], [39.7428, -105.2348], [39.7435, -105.2398], [39.7478, -105.2435], [39.7406, -105.2415], [39.7316, -105.2398], -2, [39.7316, -105.2398], [39.7406, -105.2415], [39.7478, -105.2435], [39.7435, -105.2398], [39.7428, -105.2348], [39.7404, -105.2285], 0, 3, -4, 3, 0]),
  ] },
  { id: 'portland', name: 'Portland', st: 'OR', hub: 'Salmon Street Springs', routes: [
    R('springwater', 'Springwater Corridor', 'River, wetlands and an old rail line to the east', 'Weekend mornings, by day only', 'Some people live in tents along parts of the corridor: ride by day and with company. Good pavement.', 'MAX to Morrison/SW 3rd', `
Salmon Street Springs | 45.5152,-122.6733 | Fountain on the waterfront
Tilikum Crossing | 45.5050,-122.6670 | Bridge with no private cars, from 2015
Oaks Bottom | 45.4771,-122.6555 | Wildlife refuge, with herons
Sellwood | 45.4640,-122.6550 | Coffee and old shops
Beggars Tick Marsh | 45.4745,-122.5445 | Small wetland by the path
Powell Butte Nature Park | 45.4796,-122.4995 | Turn back below the old volcano`, 'ob'),
    R('columbia-river', 'Neighborhoods and the Columbia', 'North on quiet greenways, then beside the big river', 'Clear days, for Mount Hood', 'The river path is open to wind. Loud by the airport.', 'MAX to Morrison/SW 3rd', `
Salmon Street Springs | 45.5152,-122.6733 | Fountain on the waterfront
Peninsula Park | 45.5685,-122.6740 | Sunken rose garden from 1913
Broughton Beach | 45.6004,-122.6147 | Sand and Mount Hood across the river
Marine Drive path | 45.5790,-122.5550 | Between the river and the runway
Alberta Street | 45.5585,-122.6450 | Murals, coffee and ice cream`, [0, 1, 2, 3, [45.5600, -122.5645], [45.5572, -122.5950], 4, 0]),
    R('council-crest', 'Council Crest and Washington Park', 'The big climb above downtown, through the parks', 'Clear mornings: five volcanoes from the top', 'Steep in places, with one fast descent. Wet leaves in fall.', 'MAX to Morrison/SW 3rd', `
Salmon Street Springs | 45.5152,-122.6733 | Fountain on the waterfront
Terwilliger Parkway | 45.4915,-122.6844 | Shaded parkway on the hillside
Council Crest Park | 45.4988,-122.7080 | Highest park in the city, 327 m
Hoyt Arboretum | 45.5155,-122.7165 | Trees from six continents
International Rose Test Garden | 45.5190,-122.7055 | Over 10,000 rose bushes, free`),
  ] },
  { id: 'minneapolis', name: 'Minneapolis', st: 'MN', hub: 'Mill Ruins Park, Stone Arch Bridge', routes: [
    R('grand-rounds', 'Grand Rounds: Lakes, Creek and Falls', 'Five lakes, a creek and a waterfall on bike-only paths', 'June to October', 'One way around some lakes: follow the arrows. Closed in parts after heavy snow.', 'Light rail to U.S. Bank Stadium', `
Mill Ruins Park | 44.9790,-93.2575 | Stone Arch Bridge and the old mills
Cedar Lake | 44.9588,-93.3188 | Quiet beach in the woods
Bde Maka Ska | 44.9484,-93.3058 | The largest lake in the city
Lake Harriet Bandshell | 44.9290,-93.3085 | Summer concerts and popcorn
Lake Nokomis | 44.9075,-93.2397 | Beach with food and restrooms
Minnehaha Falls | 44.9153,-93.2110 | 16 m waterfall inside the city
West River Parkway | 44.9490,-93.2060 | Bluffs over the Mississippi`, [0, 1, 2, [44.9378, -93.3043], 3, [44.9073, -93.2832], 4, 5, 6, 0]),
    R('midtown-greenway', 'Midtown Greenway and Lake of the Isles', 'The bike highway across town and back by the lakes', 'Any time: it is plowed in winter', 'The greenway runs below street level: use the ramps. Lights at night.', 'Light rail to U.S. Bank Stadium', `
Mill Ruins Park | 44.9790,-93.2575 | Stone Arch Bridge and the old mills
Sabo Bridge | 44.9540,-93.2420 | Cable bridge for bikes only, from 2007
Midtown Global Market | 44.9490,-93.2605 | Food from everywhere in an old Sears
Bde Maka Ska | 44.9480,-93.3050 | The largest lake in the city
Lake of the Isles | 44.9560,-93.3080 | Islands and grand houses
Target Field | 44.9817,-93.2776 | Ballpark next to the trail`),
    R('saint-paul', 'Two Cities: the River and Summit Avenue', 'Down the Mississippi to Saint Paul, back past the mansions', 'Weekend mornings', 'Rolling. Summit Avenue has bike lanes beside parked cars: watch the doors.', 'Light rail to U.S. Bank Stadium', `
Mill Ruins Park | 44.9790,-93.2575 | Stone Arch Bridge and the old mills
Minnehaha Falls | 44.9153,-93.2110 | 16 m waterfall inside the city
Hidden Falls Regional Park | 44.9021,-93.1900 | Shade by the river
Harriet Island | 44.9355,-93.0970 | Park across from downtown Saint Paul
Cathedral of Saint Paul | 44.9469,-93.1090 | Copper dome over the city, from 1915
Summit Avenue | 44.9415,-93.1500 | Miles of Victorian houses`),
  ] },
];
