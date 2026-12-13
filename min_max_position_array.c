#include<stdio.h>
int main()
{
    int arr[5]={45,12,66,100,4};
    int small;
    small=arr[0];
    int pos=0;
    int large;
    int los=0;
    for(int i=0;i<5;i++)
    {
        if(small>arr[i])
        {
            small = arr[i];
            pos=i;
        }
    }
    large=arr[0];
    for(int j=1;j<5;j++)
    {
        if(large<arr[j])
        {
            large=arr[j];
            los=j;
        }
    }
    
    
    printf("the position of the  smallest number  and the smallest numebr is : %d \n",pos,i);
    printf("the  position of largest number and the largest number  is : %d \n",j,large);
    return 0;
}
