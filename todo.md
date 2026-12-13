TODO:

- Add actual Cash to close calculations such a prepaids and tax stamps to calculation within buy block
- Make Net Present Value in chart say Final Present Value when not hovering
- add skelaton loaders
- multi family support
- implement captchas for sign up
- logic to see if project is viable based off the buy
- holding balance in terms of months of mortgage
- Date picker for graph
- RLS implementation
- Area Graph over time that shows the total income from a property and then the area under the curve is shaded to represent the different expenses
- check cap rate formula
- Inflation rate to home calculator
- comparison to a stock market portfolio
- Remove Coming soon tag from ai agent when released publicly
- CHECK THIS SHIT

- Current House Tracking
  - Expense upload and tracking
    - use ai to bulk read recipts and then categorize them and pull out essential details to fill out data fields
    - integrate with google drive to bulk pull in recipts
  - expense catagorization
  - excel export
  - excel import
  - real world analytics of existing properties
  - Offer predictions for the current house based on its existing data

Pitch:

- Ai integration
- Data harvesting
- mortgage rate advertizing integration

Completed:

- Arv on renovate block - Done
- when cashout refinancing is selected. the difference between the financed amount and the current equity should be added to the cash on hand - Done
- hide Cash Balance if profit is selected - Done
- the stats on the side should show the values up until the point on the graph that is being hovered over not the entire graph
- there needs to be a general analysis section that shows key metrics like roi, cash on cash return, time to pay off loan, etc.
- years dont line up
- month at which rennovation occurs causes no rental income even if it is 0 days long. Probably needs to be calculated percentage wise. Not sure if this is an issue
- fix monthly cost to own within rennovate block.
- refinance smart property tax rates
- tests for remote property storage functionality
- tax rate cost needs to increase by inflation rate to match increase in house price
- properties should be saved to localStorage when created and we need to make a page that allows you to select local properties
- there needs to be a way to export the generated graph data to a csv/xlsx/json file
- upload blocks into data base and implement login system
- Automated data pulling for appreciation rates, tax rates etc based on locality
  - property tax rate by zip code: https://api.api-ninjas.com/v1/zipcode
- when a refiancing block is placed its intial estimated value should be the intial purchase price then affected by the est home appreciation rate and the time it has been since the inital purchase
- Ai chat box in home evaluator
- Add help messages
- Auto Format title to have each word be capitalized
- sell block
- error when making new home
